import { writtenKdfIn } from './kdf'
import { isBase64, isCount, isSignPub, recordIn } from './shape'

export interface PasswordSeal {
  salt: string
  m: number
  t: number
  p: number
  sealed: string
  at?: number
}
export interface SignSeal {
  pub: string
  private: string
}
export interface Keyring {
  v: 1
  pub: string
  private: string
  sign?: SignSeal
  password: PasswordSeal
  recovery: string | null
  at: number
}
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
function passwordSealIn(value: unknown): PasswordSeal | null {
  const params = writtenKdfIn(value)
  const { salt, sealed, at } = recordIn(value) ?? {}
  if (params === null || !isBase64(salt, 8) || !isBase64(sealed, 1)) return null
  if (at === undefined) return { salt, ...params, sealed }
  return isCount(at) ? { salt, ...params, sealed, at } : null
}
function signSealIn(value: unknown): SignSeal | null | undefined {
  if (value === undefined) return undefined
  const { pub, private: sealed } = recordIn(value) ?? {}
  return isSignPub(pub) && isBase64(sealed, 1) ? { pub, private: sealed } : null
}
export function keyringIn(value: unknown): Keyring | null {
  const raw = recordIn(value) ?? {}
  const password = passwordSealIn(raw.password)
  const sign = signSealIn(raw.sign)
  if (
    raw.v !== 1 ||
    !isBase64(raw.pub, 1) ||
    !isBase64(raw.private, 1) ||
    password === null ||
    sign === null ||
    !(raw.recovery === null || isBase64(raw.recovery, 1)) ||
    typeof raw.at !== 'number' ||
    !Number.isFinite(raw.at)
  )
    return null
  const keyring: Keyring = {
    v: 1,
    pub: raw.pub,
    private: raw.private,
    password,
    recovery: raw.recovery,
    at: raw.at,
  }
  return sign === undefined ? keyring : { ...keyring, sign }
}
