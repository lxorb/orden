import { keyring } from './keyring'
import {
  BASE64,
  count,
  flag,
  isSignature,
  isSignPub,
  listOf,
  maybe,
  nullable,
  type Of,
  only,
  orRead,
  orNull,
  shaped,
  where,
} from './shape'
import { ROLES, type Role } from './types'

export { isCount } from './shape'
export const MOST_VAULTS = 50
export const TOO_MANY_VAULTS = 'that is as many vaults as one account holds'
export const MOST_MEMBERS = 10
export const MOST_ITEMS = 10000
export const TOO_MANY_ITEMS = 'that is as many items as one vault holds'
export const MOST_ITEM_BYTES = 64 * 1024
export const ITEM_TOO_LONG = `body is longer than ${String(MOST_ITEM_BYTES)} characters`
export const MOST_KEYRING_BYTES = 16 * 1024
export const MOST_META_BYTES = 64 * 1024
export const MOST_KEY_BYTES = 1024
export const MOST_VERSIONS = 30
export const MOST_PAGE = 500
export const MOST_LINKS = 500
export const MOST_LINK_VIEWS = 100
export const LONGEST_LINK = 30 * 24 * 60 * 60 * 1000
const LONGEST_EMAIL = 254
export const LONGEST_NAME = 200
export const MOST_HANDOVERS = 50
const MEMBER_STATES = ['pending', 'active', 'confirm'] as const
export type MemberState = (typeof MEMBER_STATES)[number]
const ID = /^[A-Za-z0-9_-]{8,64}$/
export function isPassId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value)
}
export function isSealed(value: unknown, most: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= most && BASE64.test(value)
}
export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}
export function isState(value: unknown): value is MemberState {
  return typeof value === 'string' && (MEMBER_STATES as readonly string[]).includes(value)
}
const id = only(isPassId)
const role = only(isRole)
const signPub = only(isSignPub)
const signature = only(isSignature)
const fromOne = where(count, (value) => value >= 1)
const text = (most: number) => only((value): value is string => typeof value === 'string' && value.length <= most)
const sealed = (most: number) => only((value): value is string => isSealed(value, most))
const sealedOrEmpty = (most: number) => only((value): value is string => value === '' || isSealed(value, most))
const keyProof = shaped({ by: signPub, sig: signature, vouch: nullable(signature) })
const handovers = listOf(shaped({ to: signPub, sig: signature }), MOST_HANDOVERS)
const accepted = shaped({ owner: signPub, sig: signature })
const pin = shaped({ owner: signPub, vouch: nullable(signature) })
const personKey = shaped({ pub: sealed(MOST_KEY_BYTES), signPub })
const keyringRow = shaped({ keyring, rev: fromOne })
const vaultRow = where(
  shaped({
    id,
    rev: count,
    meta: sealedOrEmpty(MOST_META_BYTES),
    key: nullable(sealed(MOST_KEY_BYTES)),
    keyVersion: count,
    role,
    owner: flag,
    members: count,
    deleted: flag,
    proof: maybe(keyProof),
    handovers: orRead(handovers, []),
    accepted: maybe(accepted),
    renew: (value) => (value === true ? value : undefined),
  }),
  ({ deleted, meta }) => deleted || meta !== '',
)
const itemRow = where(
  shaped({
    vault: id,
    id,
    rev: fromOne,
    key: sealedOrEmpty(MOST_KEY_BYTES),
    body: sealedOrEmpty(MOST_ITEM_BYTES),
    keyVersion: count,
    at: count,
    deleted: flag,
  }),
  ({ deleted, key, body }) => deleted === (key === '') && deleted === (body === ''),
)
const invite = shaped({
  vault: id,
  from: text(LONGEST_EMAIL),
  fromName: text(LONGEST_NAME),
  role,
  key: nullable(sealed(MOST_KEY_BYTES)),
  meta: sealed(MOST_META_BYTES),
  keyVersion: (value) => maybe(count)(value) ?? 1,
  fromKey: maybe(personKey),
  proof: maybe(keyProof),
  pin: maybe(pin),
})
const member = shaped({
  email: where(text(LONGEST_EMAIL), (email) => email !== ''),
  name: text(LONGEST_NAME),
  role,
  state: only(isState),
  pub: nullable(sealed(MOST_KEY_BYTES)),
  signPub: maybe(signPub),
  vouch: maybe(signature),
})
const changes = shaped({
  seq: count,
  more: flag,
  keyring: nullable(keyringRow),
  vaults: listOf(vaultRow),
  items: listOf(itemRow),
  invites: listOf(invite),
})
const itemPage = shaped({ items: listOf(itemRow), more: flag })
const linkRow = shaped({
  id,
  vault: id,
  item: id,
  expires: count,
  views: nullable(where(fromOne, (views) => views <= MOST_LINK_VIEWS)),
  seen: count,
  created: count,
})
const linkOpened = shaped({ body: sealed(MOST_ITEM_BYTES), expires: count, left: nullable(count) })
export type { KeyProof } from './types'
export type Handover = Of<typeof handovers>[number]
export type Accepted = Of<typeof accepted>
export type Pin = Of<typeof pin>
export type PersonKey = Of<typeof personKey>
export type KeyringRow = Of<typeof keyringRow>
export type VaultRow = Of<typeof vaultRow>
export type ItemRow = Of<typeof itemRow>
export type Version = Omit<ItemRow, 'vault' | 'id' | 'deleted'>
export type Invite = Of<typeof invite>
export type Member = Of<typeof member>
export type Changes = Of<typeof changes>
export type ItemPage = Of<typeof itemPage>
export type LinkRow = Of<typeof linkRow>
export type LinkOpened = Of<typeof linkOpened>
export function rowsIn<T>(value: unknown, each: (one: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null
  const rows = value.map(each).filter((row) => row !== null)
  return rows.length === value.length ? rows : null
}
export const keyProofIn = orNull(keyProof)
export const handoversIn = orNull(handovers)
export const acceptedIn = orNull(accepted)
export const pinIn = orNull(pin)
export const personKeyIn = orNull(personKey)
export const keyringRowIn = orNull(keyringRow)
export const vaultRowIn = orNull(vaultRow)
export const itemRowIn = orNull(itemRow)
export const inviteIn = orNull(invite)
export const memberIn = orNull(member)
export const changesIn = orNull(changes)
export const itemPageIn = orNull(itemPage)
export const linkRowIn = orNull(linkRow)
export const linkOpenedIn = orNull(linkOpened)
