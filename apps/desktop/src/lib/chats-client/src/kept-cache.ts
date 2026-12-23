import { owed } from '../../held-database/src/api'
import { isNative, log } from '../../platform/src/api'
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
export class KeptCache extends MemoryCache {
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
  private async keepDrafts(changes: readonly CacheChange[]): Promise<void> {
    const written = changes.flatMap((one) => (one.t === 'draft' ? [one.draft] : []))
    for (const draft of written) await drafts.owe(this.who, draft.chat, draft)
    const kept = new Set(written.map((one) => one.chat))
    const gone = new Set(changes.flatMap((one) => (one.t === 'undraft' || one.t === 'forget' ? [one.chat] : [])))
    if (gone.size) await drop(drafts, this.who, ({ chat }) => gone.has(chat) && !kept.has(chat))
  }
  override async write(changes: readonly CacheChange[]): Promise<void> {
    await this.keepDrafts(changes).catch((error: unknown) =>
      log('warn', `chats: a draft could not be kept: ${String(error)}`),
    )
    for (const change of changes) {
      if (change.t === 'queue') await unsent.owe(this.who, change.row.id, change.row)
      else if (change.t === 'unqueue') await drop(unsent, this.who, (row) => row.id === change.id)
      else if (change.t === 'mark') {
        const { id, tries, refused } = change
        const marked = (await unsent.of(this.who)).filter((one) => one.value.id === id)
        for (const { value } of marked) await unsent.owe(this.who, id, { ...value, tries, refused })
      }
    }
    await super.write(changes)
  }
  override async forget(): Promise<void> {
    await drop(unsent, this.who, () => true)
    await drop(drafts, this.who, () => true)
    await super.forget()
  }
}
