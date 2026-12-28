import { amend, asRecord, forget, isString, stored } from '../../platform/src/api'

const KEY = 'orden:left-record'
declare const claimed: unique symbol
export interface Claimed {
  readonly who: string
  readonly isStoreStale: boolean
  readonly [claimed]: true
}
export function claims(who: string, ownerNow: (owner: string) => string): Claimed | null {
  const { account, isStoreStale } = asRecord(stored(KEY))
  if (account === who) return { who, isStoreStale: isStoreStale === true } as Claimed
  const guest = isString(account) && ownerNow(account) === who ? { from: account } : {}
  if (amend(KEY, () => ({ account: who, mirrors: {}, isStoreStale: true, ...guest }))) {
    return { who, isStoreStale: true } as Claimed
  }
  forget(KEY)
  return null
}
export function storeRenewed({ who }: Claimed): void {
  const { account, ...left } = asRecord(stored(KEY))
  if (account === who) amend(KEY, () => ({ ...left, account, isStoreStale: undefined }))
}
export function guestLeft(): string | null {
  const { from } = asRecord(stored(KEY))
  return isString(from) ? from : null
}
