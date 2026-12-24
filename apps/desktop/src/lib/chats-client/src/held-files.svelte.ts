import { type Event, ulid } from '@orden/chats'
import { oweTogether, type Owing } from '../../held-database/src/api'
import { log } from '../../platform/src/api'
import type { OutboxRow } from './cache'
import { dropFiles, type HeldFile, kept, lettingGo } from './kept-cache'
import { postIn } from './shapes'

const stays = (error: unknown) => log('warn', `chats: a file no longer needed stays: ${String(error)}`)
class HeldFiles {
  private list = $state.raw<readonly HeldFile[]>([])
  private posted = $state.raw<ReadonlySet<string>>(new Set())
  private readonly known = new Set<string>()
  async read(who: string): Promise<void> {
    const found = await kept.of(who)
    this.known.add(who)
    const here = new Set(this.list.map((one) => one.id))
    this.list = [...found.map((one) => one.value).filter((one) => !here.has(one.id)), ...this.list]
  }
  stand(rows: readonly OutboxRow[], went: readonly string[] = []): void {
    if (went.length) this.list = this.list.filter((one) => !went.includes(one.id))
    this.posted = new Set(rows.flatMap((row) => row.holds ?? []))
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
    this.list = this.list.filter((one) => !files.includes(one))
    const owing = files.flatMap((one) => (one.who === null ? [] : lettingGo(one.who, one.id)))
    if (owing.length) oweTogether(owing).catch(stays)
  }
  close(who: string): void {
    this.known.delete(who)
    this.list = this.list.filter((one) => one.who !== who)
  }
  forget(who: string): void {
    this.close(who)
    dropFiles(who).catch(stays)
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
    keptOf: (hashes: readonly string[]) => Promise<ReadonlySet<string> | null>,
    put: (hash: string, bytes: Uint8Array) => Promise<boolean | null>,
  ): Promise<boolean | null> {
    const files = postIn(event)?.files ?? []
    if (files.length && !this.known.has(who)) return null
    const parts = new Map(
      files.flatMap(({ hash, preview }) => {
        const file = this.list.find((one) => one.who === who && one.ref.hash === hash)
        const small = preview && file?.preview ? [[preview, file.preview] as const] : []
        return file ? [[hash, file.blob] as const, ...small] : []
      }),
    )
    if (!parts.size) return true
    const there = await keptOf([...parts.keys()])
    if (!there) return null
    for (const [hash, part] of parts) {
      const went = there.has(hash) || (await put(hash, new Uint8Array(await part.arrayBuffer())))
      if (!went) return went
    }
    return true
  }
}
export const heldFiles = new HeldFiles()
