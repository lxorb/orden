import { account } from '../../accounts/src/api'
import { forget, isRecord, Kept, type KeyWith, parsed, stored, without } from '../../platform/src/api'

export class KeptByAccount<T> {
  private readonly here: Kept<T | null>
  private readonly away: Kept<Record<string, T>>
  constructor(
    key: KeyWith<':away'>,
    read: (saved: unknown) => T | null,
    private readonly first: T,
    text = (one: T | null) => (one === null ? null : JSON.stringify(one)),
  ) {
    this.away = new Kept(`${key}:away`, (saved) =>
      Object.fromEntries(
        Object.entries(isRecord(saved) ? saved : {}).map(([who, one]) => [who, read(one) ?? this.first]),
      ),
    )
    const saved = stored(key)
    if (isRecord(saved) && isRecord(saved.by)) {
      const { by } = saved
      this.away.change((all) => ({
        ...Object.fromEntries(Object.entries(by).map(([who, one]) => [who, read(one) ?? this.first])),
        ...all,
      }))
      forget(key)
    }
    this.here = new Kept(key, (one) => (one === null ? null : read(one)), { form: { read: parsed, text } })
    account.forgetWithSession((how, user) => {
      const one = account.holdsSession ? this.here.now : null
      if (user !== null && how !== 'expired') this.away.change((all) => without(all, user))
      else if (user !== null && one !== null) this.away.change((all) => ({ ...all, [user]: one }))
      if (account.holdsSession) this.here.change(() => null)
    })
  }
  private get left(): T {
    return this.away.value[account.known?.id ?? ''] ?? this.first
  }
  get value(): T {
    return (account.holdsSession ? this.here.value : null) ?? this.left
  }
  change(make: (value: T) => T): void {
    const { left } = this
    const who = account.known?.id
    if (account.holdsSession) this.here.change((one) => make(one ?? left))
    else if (who !== undefined) this.away.change((all) => ({ ...all, [who]: make(all[who] ?? left) }))
  }
}
