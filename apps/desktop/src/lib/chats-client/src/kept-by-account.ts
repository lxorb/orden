import { account } from '../../accounts/src/api'
import { forget, isRecord, Kept, stored, without } from '../../platform/src/api'

const UNNAMED = ''
export class KeptByAccount<T> {
  private readonly kept: Kept<{ by: Record<string, T> }>
  constructor(
    key: string,
    read: (saved: unknown) => T,
    private readonly first: T,
  ) {
    this.kept = new Kept(`${key}:by`, (kept) => {
      const saved = kept ?? stored(key)
      const by = isRecord(saved) && isRecord(saved.by) ? saved.by : saved === null ? {} : { [UNNAMED]: saved }
      return { by: Object.fromEntries(Object.entries(by).map(([who, one]) => [who, read(one)])) }
    })
    account.forgetWithSession((_kept, _gone, user, pressed) => {
      this.kept.change(({ by }) => {
        const named = without(by, UNNAMED)
        if (user === null) return { by: named }
        if (pressed) return { by: without(named, user) }
        const left = by[user] ?? by[UNNAMED]
        return { by: left === undefined ? named : { ...named, [user]: left } }
      })
      forget(key)
    })
  }
  private mine(by: Record<string, T>): T {
    return by[account.known?.id ?? UNNAMED] ?? by[UNNAMED] ?? this.first
  }
  get value(): T {
    return this.mine(this.kept.value.by)
  }
  change(make: (value: T) => T): void {
    this.kept.change(({ by }) => ({
      by: { ...without(by, UNNAMED), [account.known?.id ?? UNNAMED]: make(this.mine(by)) },
    }))
  }
}
