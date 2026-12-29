import type { Who } from '@orden/chats'
import { createSubscriber } from 'svelte/reactivity'
import { found } from '../../platform/src/api'
import { heldFiles } from './held-files.svelte'
import type { ChatServer } from './server'

const WAITS = { first: 2_000, most: 5 * 60_000 }
class ChatFile {
  private bytes: Promise<Blob | null> | null = null
  private address: string | null = null
  private gone = false
  private readonly drawn = createSubscriber((redraw) => {
    const undrawn = new AbortController()
    if (this.address === null)
      void found(() => this.came(), { waits: WAITS, signal: undrawn.signal }).then((url) => url && redraw())
    return () => undrawn.abort()
  })
  constructor(
    private readonly hash: string,
    private readonly fetched: () => Promise<Blob | null>,
  ) {}
  get url(): string | null {
    this.drawn()
    return this.address
  }
  blob(): Promise<Blob | null> {
    const held = heldFiles.blobOf(this.hash)
    if (held) return Promise.resolve(held)
    this.bytes ??= this.fetched()
      .catch(() => null)
      .then((blob) => {
        if (!blob) this.bytes = null
        return blob
      })
    return this.bytes
  }
  async came(): Promise<string | null> {
    const blob = await this.blob()
    if (blob && !this.gone) this.address ??= URL.createObjectURL(blob)
    return this.address
  }
  letGo(): void {
    this.gone = true
    if (this.address !== null) URL.revokeObjectURL(this.address)
  }
}
export class ChatFiles {
  private held = $state.raw<Record<string, ChatFile>>({})
  constructor(
    private readonly server: ChatServer,
    private readonly me: () => Who | null,
  ) {}
  of(chat: string, hash: string): ChatFile {
    return (this.held[`${this.me()}/${chat}/${hash}`] ??= new ChatFile(hash, () => this.server.fileOf(chat, hash)))
  }
  forget(mineToo: boolean): void {
    const all = Object.entries(this.held)
    const stays = mineToo ? [] : all.filter(([key]) => key.startsWith(`${this.me()}/`))
    this.held = Object.fromEntries(stays)
    for (const one of all) if (!stays.includes(one)) one[1].letGo()
  }
}
