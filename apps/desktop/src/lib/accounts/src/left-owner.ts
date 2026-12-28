import { amend, asRecord, forget, isString, stored } from '../../platform/src/api'

const KEY = 'orden:left-record'
export function ownsLeft(who: string, ownerNow: (owner: string) => string): void {
  const { account } = asRecord(stored(KEY))
  if (account === who) return
  const isGuest = isString(account) && ownerNow(account) === who
  if (!amend(KEY, () => ({ account: who, mirrors: {}, ...(isGuest ? { from: account } : {}) }))) forget(KEY)
}
export function guestLeft(): string | null {
  const { from } = asRecord(stored(KEY))
  return isString(from) ? from : null
}
