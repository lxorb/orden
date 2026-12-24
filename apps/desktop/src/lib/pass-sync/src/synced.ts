import { type Keyring, type Way, waysIn } from '@orden/pass/keyring'
import { isCount, isFields } from '@orden/pass/shape'
import type { Invite, KeyringRow as AccountKeyring } from '@orden/pass/wire'
import { inviteIn, itemRowIn, keyringRowIn } from '@orden/pass/wire'
import type { Change, ItemRef, ItemRow, KeyringRow, Meta, VaultRow, VersionRow } from './local'

export interface DeviceRows {
  keyring(): Promise<KeyringRow | null>
  vaults(): Promise<VaultRow[]>
  items(): Promise<ItemRow[]>
  item(vault: string, id: string): Promise<ItemRow | null>
  versions(vault: string, id: string): Promise<VersionRow[]>
  read(key: string): Promise<unknown>
  change(key: string, make: (now: unknown) => unknown): Promise<void>
}
export interface ItemBase {
  rev: number
  key: string
  body: string
  keyVersion: number
}
export function baseOf({ rev, key, body, keyVersion }: ItemBase): ItemBase {
  return { rev, key, body, keyVersion }
}
export interface VaultBase {
  rev: number
  meta: string
}
export interface Cursor {
  account: string
  seq: number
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
  const raw = await rows.read(CURSOR)
  if (!isFields(raw) || typeof raw.account !== 'string' || !isCount(raw.seq)) return null
  return { account: raw.account, seq: raw.seq }
}
export function cursorMeta(cursor: Cursor | null): Meta {
  return [CURSOR, cursor]
}
async function itemKeptOf(rows: DeviceRows, key: string): Promise<ItemBase | null> {
  const raw = await rows.read(key)
  if (!isFields(raw) || !isCount(raw.rev) || !isCount(raw.keyVersion)) return null
  if (typeof raw.key !== 'string' || typeof raw.body !== 'string') return null
  return { rev: raw.rev, key: raw.key, body: raw.body, keyVersion: raw.keyVersion }
}
export async function itemBaseOf(rows: DeviceRows, vault: string, id: string): Promise<ItemBase | null> {
  return await itemKeptOf(rows, itemKey(vault, id))
}
export async function itemAskedOf(rows: DeviceRows, at: ItemRef): Promise<ItemBase | null> {
  return await itemKeptOf(rows, askedKey(at.vault, at.id))
}
export function itemAskedMeta({ vault, id }: ItemRef, asked: ItemBase): Meta {
  return [askedKey(vault, id), asked]
}
export function itemBaseMeta(vault: string, id: string, base: ItemBase | null): Meta[] {
  return [
    [itemKey(vault, id), base],
    [askedKey(vault, id), null],
  ]
}
export async function vaultBaseOf(rows: DeviceRows, id: string): Promise<VaultBase | null> {
  const raw = await rows.read(vaultKey(id))
  if (!isFields(raw) || !isCount(raw.rev) || typeof raw.meta !== 'string') return null
  return { rev: raw.rev, meta: raw.meta }
}
export function vaultBaseMeta(id: string, base: VaultBase | null): Meta {
  return [vaultKey(id), base]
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
export async function replacedOf(rows: DeviceRows): Promise<ItemRow[]> {
  const raw = await rows.read(REPLACED)
  if (!Array.isArray(raw)) return []
  return raw.flatMap((one) => {
    const row = itemRowIn(one)
    return row ? [{ ...row, pending: false }] : []
  })
}
export function replacedMeta(replaced: readonly ItemRow[]): Meta {
  return [REPLACED, replaced.length ? replaced : null]
}
export async function invitesOf(rows: DeviceRows): Promise<Invite[]> {
  const raw = await rows.read(INVITES)
  if (!Array.isArray(raw)) return []
  return raw.flatMap((one) => inviteIn(one) ?? [])
}
export function invitesMeta(invites: readonly Invite[]): Meta {
  return [INVITES, invites.length ? invites : null]
}
