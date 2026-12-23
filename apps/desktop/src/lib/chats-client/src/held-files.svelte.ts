import { type Event, type FileRef, ulid } from '@orden/chats'
import { owed } from '../../held-database/src/api'
import { log } from '../../platform/src/api'
import { putBlob } from './http'
import { drop } from './kept-cache'
import { postedIn } from './shapes'

export interface HeldFile {
  readonly id: string
  readonly who: string | null
  readonly draft: string
  readonly message: string | null
  readonly ref: FileRef
  readonly blob: Blob
  readonly preview?: Blob
}
export const kept = owed<HeldFile>('chat-file')
const unkept = (error: unknown) => log('warn', `chats: a file to send could not be kept: ${String(error)}`)
class HeldFiles {
  private list = $state.raw<readonly HeldFile[]>([])
  private readonly there = new WeakSet<Blob>()
  async read(who: string): Promise<void> {
    const found = await kept.of(who).catch(() => [])
    const here = new Set(this.list.map((one) => one.id))
    this.list = [...found.map((one) => one.value).filter((one) => !here.has(one.id)), ...this.list]
  }
  ofDraft(who: string | null, draft: string): readonly HeldFile[] {
    return this.list.filter((one) => one.who === who && one.draft === draft && one.message === null)
  }
  add(made: Omit<HeldFile, 'id'>): void {
    const file = { ...made, id: ulid(Date.now(), Math.random) }
    this.list = [...this.list, file]
    this.keep(file)
  }
  private keep(file: HeldFile): void {
    if (file.who !== null) kept.owe(file.who, file.id, file).catch(unkept)
  }
  private name(which: (one: HeldFile) => boolean, message: string | null): void {
    this.list = this.list.map((one) => {
      if (!which(one)) return one
      const named = { ...one, message }
      this.keep(named)
      return named
    })
  }
  send(who: string | null, draft: string, message: string): FileRef[] {
    const files = this.ofDraft(who, draft)
    this.name((one) => files.includes(one), message)
    return files.map((one) => one.ref)
  }
  takeBack(who: string, unsent: (message: string) => boolean): void {
    this.name((one) => one.who === who && one.message !== null && unsent(one.message), null)
  }
  letGo(which: (one: HeldFile) => boolean): void {
    const files = this.list.filter(which)
    if (!files.length) return
    const gone = new Set(files.map((one) => one.id))
    this.list = this.list.filter((one) => !gone.has(one.id))
    for (const who of new Set(files.map((one) => one.who))) {
      if (who !== null) drop(kept, who, (one) => gone.has(one.id)).catch(unkept)
    }
  }
  blobOf(hash: string): Blob | null {
    for (const { ref, blob, preview } of this.list) {
      if (ref.hash === hash) return blob
      if (ref.preview === hash && preview) return preview
    }
    return null
  }
  async up(event: Event, other: () => boolean): Promise<boolean | null> {
    const message = postedIn(event)
    for (const { ref, blob, preview } of this.list.filter((one) => message !== null && one.message === message)) {
      for (const [hash, part] of [
        [ref.hash, blob],
        [ref.preview, preview],
      ] as const) {
        if (!hash || !part || this.there.has(part)) continue
        const bytes = new Uint8Array(await part.arrayBuffer())
        const went = other() ? null : await putBlob(hash, bytes)
        if (!went) return went
        this.there.add(part)
      }
    }
    return true
  }
}
export const heldFiles = new HeldFiles()
