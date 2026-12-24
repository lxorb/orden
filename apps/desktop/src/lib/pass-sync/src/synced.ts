import { type Keyring, type Way, waysIn } from '@orden/pass/keyring'
import { sealedRevOf } from '@orden/pass/keys'
import { count, eachIn, type Of, orNull, shaped, string } from '@orden/pass/shape'
import type { Invite, KeyringRow as AccountKeyring } from '@orden/pass/wire'
import { inviteIn, itemRowIn, keyringRowIn } from '@orden/pass/wire'
import { refOf, type Change, type ItemRef, type ItemRow, type KeyringRow, type Meta } from './local'
import type { VaultRow, VersionRow } from './local'

export interface DeviceRows {
  keyring(): Promise<KeyringRow | null>
  vaults(): Promise<VaultRow[]>
  items(): Promise<ItemRow[]>
  item(vault: string, id: string): Promise<ItemRow | null>
  versions(vault: string, id: string): Promise<VersionRow[]>
  read(key: string): Promise<unknown>
  change(key: string, make: (now: unknown) => unknown): Promise<void>
}
const itemBase = orNull(shaped({ rev: count, key: string, body: string, keyVersion: count }))
const seenAt = orNull(shaped({ body: string, seen: (value) => (typeof value === 'number' ? value : undefined) }))
const vaultBase = orNull(shaped({ rev: count, meta: string }))
const cursor = orNull(shaped({ account: string, seq: count, owes: (value) => (value === true ? value : undefined) }))
export type ItemBase = Of<typeof itemBase>
export type VaultBase = Of<typeof vaultBase>
export interface Cursor {
  account: string
  seq: number
}
const NOWHERE: ItemBase = { rev: 0, key: '', body: '', keyVersion: 0 }
export function baseOf({ rev, key, body, keyVersion }: ItemBase): ItemBase {
  return { rev, key, body, keyVersion }
}
const CURSOR = 'sync'
const KEYRING = 'base:keyring'
const ACCOUNT_KEYRING = 'account-keyring'
const REPLACED = 'replaced'
const SUPERSEDED = 'superseded'
const INVITES = 'invites'
const itemKey = (vault: string, id: string) => `base:item:${vault}:${id}`
const askedKey = (vault: string, id: string) => `asked:item:${vault}:${id}`
const vaultKey = (id: string) => `base:vault:${id}`
export async function cursorOf(rows: DeviceRows): Promise<Cursor | null> {
  const now = cursor(await rows.read(CURSOR))
  return now && { account: now.account, seq: now.owes ? now.seq : 0 }
}
export function cursorMeta(now: Cursor | null): Meta {
  return [CURSOR, now && { ...now, owes: true }]
}
export async function itemBaseOf(rows: DeviceRows, vault: string, id: string): Promise<ItemBase | null> {
  const base = itemBase(await rows.read(itemKey(vault, id)))
  return base?.body ? base : null
}
function seenIn(kept: unknown): number | null {
  const now = seenAt(kept)
  return now && (now.seen ?? sealedRevOf(now.body))
}
export async function seenOf(rows: DeviceRows, { vault, id }: ItemRef): Promise<number | null> {
  return seenIn(await rows.read(itemKey(vault, id)))
}
export async function pastSeen(rows: DeviceRows, row: ItemRef & Pick<ItemRow, 'body'>): Promise<number> {
  const seen = await seenOf(rows, row)
  return seen === null ? 1 : (sealedRevOf(row.body) ?? -1) - seen
}
export async function itemAskedOf(rows: DeviceRows, { vault, id }: ItemRef): Promise<ItemBase | null> {
  return itemBase(await rows.read(askedKey(vault, id)))
}
export function itemAskedMeta({ vault, id }: ItemRef, asked: ItemBase): Meta {
  return [askedKey(vault, id), asked]
}
export function itemBaseMeta(vault: string, id: string, base: ItemBase | 'deleted' | null): Meta[] {
  const here = base === 'deleted' ? null : base
  const after = (kept: unknown) => {
    const last = seenIn(kept)
    const now = here && sealedRevOf(here.body)
    const past = base === 'deleted' && last !== null ? Math.floor(last) + 0.5 : last
    const seen = now === null || past === null ? (now ?? past) : Math.max(now, past)
    return here || seen !== null ? { ...baseOf(here ?? NOWHERE), ...(seen !== null && { seen }) } : null
  }
  return [
    [itemKey(vault, id), after],
    [askedKey(vault, id), null],
  ]
}
export function metaOf({ vaults = [], items = [], dropVersions = [], meta = [] }: Change): Meta[] {
  const dropped = new Set(dropVersions.map(refOf))
  return [
    ...(dropped.size ? [replacedMeta((kept) => kept.filter((one) => !dropped.has(refOf(one))))] : []),
    ...vaults.flatMap((one) => (one.pending ? [] : [vaultBaseMeta(one.id, one.deleted ? null : one)])),
    ...items.flatMap((one) => (one.pending ? [] : itemBaseMeta(one.vault, one.id, one.deleted ? null : one))),
    ...meta,
  ]
}
export async function vaultBaseOf(rows: DeviceRows, id: string): Promise<VaultBase | null> {
  return vaultBase(await rows.read(vaultKey(id)))
}
export function vaultBaseMeta(id: string, base: VaultBase | null): Meta {
  return [vaultKey(id), base && { rev: base.rev, meta: base.meta }]
}
export async function keyringBaseOf(rows: DeviceRows): Promise<AccountKeyring | null> {
  return keyringRowIn(await rows.read(KEYRING))
}
export function keyringBaseMeta(row: AccountKeyring | null): Meta {
  return [KEYRING, row && { keyring: row.keyring, rev: row.rev }]
}
export function changedKeyring(row: KeyringRow, keyring: Keyring): Change {
  return {
    keyring: { keyring, rev: row.rev + 1, pending: true },
    meta: row.pending ? [] : [keyringBaseMeta(row)],
  }
}
export async function supersededOf(rows: DeviceRows): Promise<Way[]> {
  return waysIn(await rows.read(SUPERSEDED))
}
export function supersededMeta(ways: readonly Way[]): Meta {
  return [SUPERSEDED, ways.length ? ways : null]
}
export async function accountKeyringOf(rows: DeviceRows): Promise<AccountKeyring | null> {
  return keyringRowIn(await rows.read(ACCOUNT_KEYRING))
}
export function accountKeyringMeta(row: AccountKeyring | null): Meta {
  return [ACCOUNT_KEYRING, row]
}
const replacedIn = (kept: unknown) => eachIn(kept, itemRowIn).map((row) => ({ ...row, pending: false }))
export async function replacedOf(rows: DeviceRows): Promise<ItemRow[]> {
  return replacedIn(await rows.read(REPLACED))
}
export function replacedMeta(next: (kept: readonly ItemRow[]) => readonly ItemRow[]): Meta {
  return [REPLACED, (kept: unknown) => next(replacedIn(kept))]
}
export async function invitesOf(rows: DeviceRows): Promise<Invite[]> {
  return eachIn(await rows.read(INVITES), inviteIn)
}
export function invitesMeta(invites: readonly Invite[]): Meta {
  return [INVITES, invites.length ? invites : null]
}
