import type { Who } from '@orden/chats'
import { createSubscriber } from 'svelte/reactivity'
import { found } from '../../platform/src/api'
import { heldFiles } from './held-files.svelte'
import type { ChatServer } from './server'

const WAITS = { first: 2_000, most: 5 * 60_000 }
const SURELY_CACHED = 2 * 1024 * 1024
class ChatFile {
  private bytes: Promise<Blob | null> | null = null
  private address: string | null = null
  private gone = false
  private seen = false
  private kept: 'coming' | 'large' | null = null
  private readonly drawn = createSubscriber((redraw) => {
    const undrawn = new AbortController()
    this.seen = true
    if (this.address === null)
      void found(() => this.came(), { waits: WAITS, signal: undrawn.signal }).then((url) => url && redraw())
    return () => {
      undrawn.abort()
      this.seen = false
      this.rest()
    }
  })
  constructor(
    private readonly hash: string,
    private readonly fetched: () => Promise<Blob | null>,
    private readonly made: Made,
    private readonly unused: (file: ChatFile) => void,
  ) {}
  get url(): string | null {
    this.drawn()
    return this.address
  }
  blob(): Promise<Blob | null> {
    if (this.bytes) return this.bytes
    this.kept = 'coming'
    this.bytes = Promise.resolve(heldFiles.blobOf(this.hash) ?? this.fetched())
      .catch(() => null)
      .then(async (whole) => {
        const blob = whole && (await this.made(whole))
        if (!blob) this.bytes = null
        this.kept = whole && whole.size > SURELY_CACHED ? 'large' : null
        this.rest()
        return blob
      })
    return this.bytes
  }
  private async came(): Promise<string | null> {
    const blob = await this.blob()
    if (blob && !this.gone) this.address ??= URL.createObjectURL(blob)
    return this.address
  }
  private rest(): void {
    if (!this.seen && !this.kept) this.unused(this)
  }
  letGo(): void {
    this.gone = true
    if (this.address !== null) URL.revokeObjectURL(this.address)
  }
}
export type Made = (whole: Blob) => Blob | Promise<Blob>
const asItCame: Made = (whole) => whole
export class ChatFiles {
  private held = $state.raw<Record<string, ChatFile>>({})
  constructor(
    private readonly server: ChatServer,
    private readonly me: () => Who | null,
  ) {}
  url(chat: string, hash: string, made = asItCame): string | null {
    const key = `${this.me()}/${chat}/${hash}${made === asItCame ? '' : '/made'}`
    const unused = (file: ChatFile) => {
      if (this.held[key] === file) Reflect.deleteProperty(this.held, key)
      file.letGo()
    }
    const fetched = () => this.server.fileOf(chat, hash)
    return (this.held[key] ??= new ChatFile(hash, fetched, made, unused)).url
  }
  async blob(chat: string, hash: string): Promise<Blob | null> {
    const drawn = this.held[`${this.me()}/${chat}/${hash}`]
    return drawn ? drawn.blob() : (heldFiles.blobOf(hash) ?? this.server.fileOf(chat, hash))
  }
  forget(mineToo: boolean): void {
    const all = Object.entries(this.held)
    const stays = mineToo ? [] : all.filter(([key]) => key.startsWith(`${this.me()}/`))
    this.held = Object.fromEntries(stays)
    for (const one of all) if (!stays.includes(one)) one[1].letGo()
  }
}
