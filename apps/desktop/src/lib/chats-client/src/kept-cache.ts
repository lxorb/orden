import { owed } from '../../held-database/src/api'
import { bySending, type CacheChange, MemoryCache, type OutboxRow } from './cache'

const unsent = owed<OutboxRow>('chat')
export class KeptCache extends MemoryCache {
  constructor(private readonly who: string) {
    super()
  }
  override async outbox(): Promise<OutboxRow[]> {
    return (await unsent.of(this.who)).map((one) => one.value).sort(bySending)
  }
  override async write(changes: readonly CacheChange[]): Promise<void> {
    for (const change of changes) {
      if (change.t === 'queue') await unsent.owe(this.who, change.row.id, change.row)
      if (change.t !== 'unqueue' && change.t !== 'mark') continue
      const kept = (await unsent.of(this.who)).filter((one) => one.value.id === change.id)
      if (change.t === 'unqueue') await unsent.paid(kept)
      else {
        const { id, tries, refused } = change
        for (const { value } of kept) await unsent.owe(this.who, id, { ...value, tries, refused })
      }
    }
    await super.write(changes)
  }
  override async forget(): Promise<void> {
    await unsent.paid(await unsent.of(this.who))
    await super.forget()
  }
}
