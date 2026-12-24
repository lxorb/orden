import { writtenKdfIn } from './kdf'
import { count, isBase64, isSignPub, nullable, type Of, only, orElse, orNull, refused, shaped } from './shape'

const sealed = only((value): value is string => isBase64(value, 1))
const salted = shaped({
  salt: only((value): value is string => isBase64(value, 8)),
  m: count,
  t: count,
  p: count,
  sealed,
  at: orElse(count, undefined),
})
const signSeal = shaped({ pub: only(isSignPub), private: sealed })
export const keyring = shaped({
  v: only((value): value is 1 => value === 1),
  pub: sealed,
  private: sealed,
  password: (value) => (writtenKdfIn(value) ? salted(value) : refused()),
  recovery: nullable(sealed),
  at: only((value): value is number => typeof value === 'number' && Number.isFinite(value)),
  sign: orElse(signSeal, undefined),
})
export type PasswordSeal = Of<typeof salted>
export type SignSeal = Of<typeof signSeal>
export type Keyring = Of<typeof keyring>
export const keyringIn = orNull(keyring)
export type Way = 'password' | 'recovery'
const WAYS: readonly Way[] = ['password', 'recovery']
export function waysIn(value: unknown): Way[] {
  return Array.isArray(value) ? WAYS.filter((one) => value.includes(one)) : []
}
export function mergedKeyring(
  was: Keyring | null,
  mine: Keyring,
  theirs: Keyring,
): { keyring: Keyring; lost: readonly Way[] } {
  const same = (way: Way, one: Keyring, other: Keyring | null) =>
    JSON.stringify(one[way]) === JSON.stringify(other?.[way])
  const [older, newer] = mine.at > theirs.at ? [theirs, mine] : [mine, theirs]
  const from = (way: Way) => (same(way, newer, was) ? older : newer)
  const keyring: Keyring = {
    ...mine,
    ...theirs,
    password: from('password').password,
    recovery: from('recovery').recovery,
    at: newer.at + 1,
  }
  return { keyring, lost: WAYS.filter((way) => !same(way, mine, was) && !same(way, mine, keyring)) }
}
