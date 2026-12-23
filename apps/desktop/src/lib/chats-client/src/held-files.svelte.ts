import { type Event, type FileRef, ulid } from '@orden/chats'
import { owed, oweTogether, type Owing } from '../../held-database/src/api'
import { log } from '../../platform/src/api'
import type { OutboxRow } from './cache'
import { drop } from './kept-cache'
import { draftKeyOf, postIn } from './shapes'

export interface HeldFile {
  readonly id: string
  readonly who: string | null
  readonly draft: string
  readonly ref: FileRef
  readonly blob: Blob
  readonly preview?: Blob
}
export const kept = owed<HeldFile>('chat-file')
class HeldFiles {
  private list = $state.raw<readonly HeldFile[]>([])
  private posted = $state.raw<ReadonlySet<string>>(new Set())
  private readonly there = new WeakSet<Blob>()
  async read(who: string): Promise<void> {
    const found = await kept.of(who).catch(() => [])
    const here = new Set(this.list.map((one) => one.id))
    this.list = [...found.map((one) => one.value).filter((one) => !here.has(one.id)), ...this.list]
  }
  stand(who: string, rows: readonly OutboxRow[]): void {
    const left = this.list.filter((one) => one.who === who)
    const posted: string[] = []
    for (const { chat, event } of rows) {
      const post = postIn(event)
      const draft = draftKeyOf(chat, post?.parent)
      for (const { hash } of post?.files ?? []) {
        const at = left.findIndex((one) => one.draft === draft && one.ref.hash === hash)
        if (at >= 0) posted.push(...left.splice(at, 1).map((one) => one.id))
      }
    }
    this.posted = new Set(posted)
  }
  follow(who: string, rows: readonly OutboxRow[]): void {
    const was = this.posted
    this.stand(who, rows)
    this.letGo((one) => one.who === who && was.has(one.id) && !this.posted.has(one.id))
  }
  ofDraft(who: string | null, draft: string): readonly HeldFile[] {
    return this.list.filter((one) => one.who === who && one.draft === draft && !this.posted.has(one.id))
  }
  async add(made: readonly Omit<HeldFile, 'id'>[], from: readonly Owing[] = []): Promise<readonly HeldFile[]> {
    const files = made.map((one) => ({ ...one, id: ulid(Date.now(), Math.random) }))
    const owing = files.flatMap((one) => (one.who === null ? [] : [kept.owing(one.who, one.id, () => one)]))
    await oweTogether([...owing, ...from])
    this.list = [...this.list, ...files]
    return files
  }
  letGo(which: (one: HeldFile) => boolean): void {
    const files = this.list.filter(which)
    if (!files.length) return
    const gone = new Set(files.map((one) => one.id))
    this.list = this.list.filter((one) => !gone.has(one.id))
    for (const who of new Set(files.map((one) => one.who))) {
      if (who === null) continue
      drop(kept, who, (one) => gone.has(one.id)).catch((error: unknown) =>
        log('warn', `chats: a file no longer needed stays: ${String(error)}`),
      )
    }
  }
  blobOf(hash: string): Blob | null {
    for (const { ref, blob, preview } of this.list) {
      if (ref.hash === hash) return blob
      if (ref.preview === hash && preview) return preview
    }
    return null
  }
  async up(
    who: string,
    event: Event,
    put: (hash: string, bytes: Uint8Array) => Promise<boolean | null>,
  ): Promise<boolean | null> {
    for (const { hash, preview } of postIn(event)?.files ?? []) {
      const file = this.list.find((one) => one.who === who && one.ref.hash === hash)
      for (const [name, part] of [
        [hash, file?.blob],
        [preview, file?.preview],
      ] as const) {
        if (!name || !part || this.there.has(part)) continue
        const went = await put(name, new Uint8Array(await part.arrayBuffer()))
        if (!went) return went
        this.there.add(part)
      }
    }
    return true
  }
}
export const heldFiles = new HeldFiles()
