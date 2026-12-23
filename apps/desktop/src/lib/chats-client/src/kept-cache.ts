import { owed, oweTogether, type Owing } from '../../held-database/src/api'
import { isNative } from '../../platform/src/api'
import { bySending, type CacheChange, type ChatCache, type DraftRow, MemoryCache, type OutboxRow } from './cache'

const unsent = owed<OutboxRow>('chat')
const drafts = owed<DraftRow>('chat-draft')
export async function drop<T>(
  from: ReturnType<typeof owed<T>>,
  who: string,
  which: (value: T) => boolean,
): Promise<void> {
  await from.paid((await from.of(who)).filter((one) => which(one.value)))
}
export async function cacheOf(id: string, user: boolean): Promise<ChatCache> {
  return isNative && user ? (await import('./native-cache')).nativeCache(id) : new KeptCache(id)
}
class KeptCache extends MemoryCache {
  constructor(private readonly who: string) {
    super()
  }
  override async outbox(): Promise<OutboxRow[]> {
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
    const owing = changes.flatMap((one) => this.owing(one))
    if (owing.length) await oweTogether(owing)
    await super.write(changes)
  }
  override async forget(): Promise<void> {
    await drop(unsent, this.who, () => true)
    await drop(drafts, this.who, () => true)
    await super.forget()
  }
}
