import { owed, oweTogether, type Owing } from '../../held-database/src/api'
import { isNative } from '../../platform/src/api'
import { bySending, type CacheChange, type ChatCache, type DraftRow, MemoryCache, type OwedRow } from './cache'
import type { Filed } from './shapes'

export interface HeldFile extends Filed {
  readonly who: string | null
  readonly draft: string
  readonly blob: Blob
  readonly preview?: Blob
}
export const kept = owed<HeldFile>('chat-file')
const taken = owed<readonly string[]>('chat-file-taken')
const unsent = owed<OwedRow>('chat')
const drafts = owed<DraftRow>('chat-draft')
export function lettingGo(who: string, id: string, row?: string, back = false): Owing[] {
  let free = false
  const claim = taken.owing(who, id, (by = []) => {
    const others = by.filter((one) => one !== row)
    free = !others.length
    return free ? undefined : others
  })
  return back ? [claim] : [claim, kept.owing(who, id, (file) => (free ? undefined : file))]
}
export function filesTaken(who: string, changes: readonly CacheChange[]): Owing[] {
  return changes.flatMap((one) => {
    if (one.t !== 'queue') return []
    const { id: row, holds = [] } = one.row
    return holds.map((id) => taken.owing(who, id, (by = []) => (by.includes(row) ? by : [...by, row])))
  })
}
export function filesLeft(who: string, changes: readonly CacheChange[]): Owing[] {
  return changes.flatMap((one) =>
    one.t === 'unqueue' ? (one.holds ?? []).flatMap((id) => lettingGo(who, id, one.id, one.back)) : [],
  )
}
export async function drop<T>(
  from: ReturnType<typeof owed<T>>,
  who: string,
  which: (value: T) => boolean,
): Promise<void> {
  await from.paid((await from.of(who)).filter((one) => which(one.value)))
}
export async function dropFiles(who: string): Promise<void> {
  await drop(kept, who, () => true)
  await drop(taken, who, () => true)
}
export async function cacheOf(id: string, user: boolean): Promise<ChatCache> {
  return isNative && user ? (await import('./native-cache')).nativeCache(id) : new KeptCache(id)
}
class KeptCache extends MemoryCache {
  constructor(private readonly who: string) {
    super()
  }
  override async outbox(): Promise<OwedRow[]> {
    return (await unsent.of(this.who)).map((one) => one.value).sort(bySending)
  }
  override drafts(): Promise<DraftRow[]> {
    return drafts.of(this.who).then(
      (kept) => kept.map((one) => one.value),
      () => super.drafts(),
    )
  }
  private owing(change: CacheChange): Owing[] {
    switch (change.t) {
      case 'queue':
        return [unsent.owing(this.who, change.row.id, () => change.row)]
      case 'unqueue':
        return [unsent.owing(this.who, change.id, () => undefined)]
      case 'mark': {
        const { id, tries, refused } = change
        return [unsent.owing(this.who, id, (was) => was && { ...was, tries, refused })]
      }
      case 'draft':
        return [drafts.owing(this.who, change.draft.chat, () => change.draft)]
      case 'undraft':
        return [drafts.owing(this.who, change.chat, () => undefined)]
      case 'chat':
      case 'message':
      case 'unmessage':
      case 'forget':
        return []
    }
  }
  override async write(changes: readonly CacheChange[]): Promise<void> {
    const rows = changes.flatMap((one) => this.owing(one))
    const owing = [...rows, ...filesTaken(this.who, changes), ...filesLeft(this.who, changes)]
    if (owing.length) await oweTogether(owing)
    await super.write(changes)
  }
  override async forget(): Promise<void> {
    await drop(unsent, this.who, () => true)
    await drop(drafts, this.who, () => true)
    await super.forget()
  }
}
