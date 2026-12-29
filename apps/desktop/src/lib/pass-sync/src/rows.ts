import type { Opened, OpenedItem } from '@orden/pass/keys'
import { newKey } from '@orden/pass/crypto'
import { newEnvelope } from '@orden/pass/envelope'
import type { ImportedVault } from '@orden/pass/import/types'
import { openItem, openVault, openVersion, sealedRevOf, sealItem, sealVersion, unwrapVaultKey } from '@orden/pass/keys'
import type { Envelope, Folder, Item, Vault, VaultMeta } from '@orden/pass/types'
import { log } from '../../platform/src/api'
import { attachmentsUnder } from './item-keys'
import {
  KEPT_AFTER_DELETE,
  refOf,
  type Change,
  type ItemRef,
  type ItemRow,
  type VaultRow,
  type VersionRow,
} from './local'
import { same } from './merge'
import { hidesPasswords, isOwn, mayEdit } from './share-rules'
import { NOT_YOUR_ROLE } from './sync'
import { replacedMeta, replacedOf, seenOf, type DeviceRows, type ItemBase } from './synced'

export interface HeldVault {
  key: Uint8Array<ArrayBuffer>
  row: VaultRow
  vault: Vault
}
export interface HeldItem {
  key: Uint8Array<ArrayBuffer>
  row: ItemRow
  item: Item
}
export interface HeldVaults {
  opened: Opened
  vaults: ReadonlyMap<string, HeldVault>
}
export interface Held extends HeldVaults {
  places: ReadonlyMap<string, HeldItem>
  items: ReadonlyMap<string, HeldItem>
}
export type Rows = Pick<Change, 'vaults' | 'items'>
export interface Put extends ItemRef {
  envelope: Envelope
  itemKey?: Uint8Array<ArrayBuffer>
  fresh?: true
  history?: readonly Kept[] | undefined
}
export interface Sealed {
  change: Required<Pick<Change, 'items' | 'versions'>>
  made: Item[]
}
export function newId(): string {
  return globalThis.crypto.randomUUID()
}
export function nothingHeld(opened: Opened): Held {
  return { opened, vaults: new Map(), places: new Map(), items: new Map() }
}
function vaultOf(row: VaultRow, meta: VaultMeta): Vault {
  const { id, rev, role, members } = row
  return { ...meta, id, rev, role, members, shared: members > 1 }
}
export function metaOf(vault: Vault): VaultMeta {
  return {
    v: 1,
    name: vault.name,
    description: vault.description,
    color: vault.color,
    icon: vault.icon,
    ...(vault.mark ? { mark: vault.mark } : {}),
    folders: vault.folders,
    hidePasswordsFromViewers: vault.hidePasswordsFromViewers,
    ...(vault.people ? { people: vault.people } : {}),
  }
}
function itemOf(row: ItemRef & { rev: number }, envelope: Envelope): Item {
  return { ...envelope, id: row.id, vault: row.vault, rev: row.rev }
}
export function envelopeOf(item: Item): Envelope {
  return {
    v: 1,
    content: item.content,
    folder: item.folder,
    trashed: item.trashed,
    pinned: item.pinned,
    monitored: item.monitored,
    attachments: item.attachments,
    created: item.created,
    modified: item.modified,
    used: item.used,
  }
}
export function holdsAll(theirs: Envelope, mine: Envelope): boolean {
  const there = new Set(theirs.attachments.map((one) => one.id))
  return same(mine.content, theirs.content) && mine.attachments.every((one) => there.has(one.id))
}
export function tombstoneOf(row: ItemRow, at: number): ItemRow {
  return { ...row, rev: row.rev + 1, key: '', body: '', at, pending: true, deleted: true }
}
export function pendingRow(
  { vault, id }: ItemRef,
  { rev, keyVersion, at }: Pick<ItemRow, 'rev' | 'keyVersion' | 'at'>,
  { key, body }: { key: string; body: string },
): ItemRow {
  return { vault, id, rev, key, body, keyVersion, at, pending: true, deleted: false }
}
export function nextRevOf(rev: number, ...bodies: string[]): number {
  return bodies.reduce((high, one) => Math.max(high, (sealedRevOf(one) ?? 0) + 1), rev)
}
export type SealedRow = Omit<ItemBase, 'rev'> & ItemRef
export async function openedRow(vaultKey: Uint8Array<ArrayBuffer>, row: SealedRow): Promise<OpenedItem | null> {
  if (row.body === '') return null
  try {
    return await openItem(vaultKey, row.vault, row.id, row.key, row.body, row.keyVersion)
  } catch {
    return null
  }
}
export interface Kept extends Omit<OpenedItem, 'rev'> {
  at: number
  refused?: true | undefined
}
export async function versionsOf(
  rows: DeviceRows,
  vaultKey: Uint8Array<ArrayBuffer>,
  { vault, id }: ItemRef,
  kept: readonly Kept[],
  before = 0,
): Promise<VersionRow[]> {
  const last = (await rows.versions(id)).reduce((most, one) => Math.max(most, one.rev), before)
  return await Promise.all(
    kept.map(async ({ at, refused, envelope, itemKey }, index) => {
      const rev = last + 1 + index
      const sealed = await sealVersion(vaultKey, vault, id, rev, envelope, itemKey)
      return { vault, id, rev, at, ...sealed, ...(refused && { refused }) }
    }),
  )
}
export function replacedIn<T extends { envelope: Envelope }>(next: Envelope, was: T): T[] {
  return same(was.envelope.content, next.content) ? [] : [was]
}
export async function replacedKept(rows: DeviceRows, held: Held): Promise<Change> {
  const replaced = await replacedOf(rows)
  if (!replaced.length) return {}
  const versions: VersionRow[] = []
  const unopened: ItemRow[] = []
  const opened: { was: ItemRow; key: HeldVault['key']; kept: Kept }[] = []
  const vaults = new Map((await rows.vaults()).map((one) => [one.id, one]))
  const living = (await rows.items()).filter((one) => !one.deleted)
  const boxOf = async ({ vault }: ItemRow) => {
    const row = vaults.get(vault)
    return row ? await openedVault(held, row) : null
  }
  for (const was of replaced) {
    const box = await boxOf(was)
    if (!box) {
      if (vaults.get(was.vault)?.deleted === false) unopened.push(was)
      continue
    }
    const old = await openedRow(box.key, was)
    if (old) opened.push({ was, key: box.key, kept: { ...old, at: was.at } })
  }
  for (const [index, { was, key, kept }] of opened.entries()) {
    const later = opened.slice(index + 1).find((one) => one.was.id === was.id)
    const now = living.find((one) => refOf(one) === refOf(was)) ?? living.find((one) => one.id === was.id)
    const there = now && (await boxOf(now))
    const next = later?.kept ?? (there && (await openedRow(there.key, now)))
    const before = versions.filter((one) => one.id === was.id).at(-1)?.rev
    versions.push(...(await versionsOf(rows, key, was, next ? replacedIn(next.envelope, kept) : [kept], before)))
  }
  return { versions, meta: unopened.length < replaced.length ? [replacedMeta(() => unopened)] : [] }
}
export function importedPuts(vault: string, folders: Folder[], imported: ImportedVault, now: number): Put[] {
  return imported.items.map((one) => {
    const created = one.created ?? now
    const envelope: Envelope = {
      ...newEnvelope(one.content, created),
      modified: one.modified ?? created,
      pinned: one.pinned,
      trashed: one.trashed ? now : null,
      folder: folderFor(folders, one.folder),
    }
    return { vault, id: newId(), envelope, fresh: true }
  })
}
function folderFor(folders: Folder[], path: string | null): string | null {
  if (path === null) return null
  let parent: string | null = null
  for (const name of path.split('/').map((one) => one.trim())) {
    if (name === '') continue
    const under: string | null = parent
    const found: Folder | undefined = folders.find((one) => one.parent === under && one.name === name)
    const folder: Folder = found ?? { id: newId(), name, parent: under }
    if (!found) folders.push(folder)
    parent = folder.id
  }
  return parent
}
function sameItem(one: ItemRow, other: ItemRow): boolean {
  const same = one.vault === other.vault && one.rev === other.rev && one.pending === other.pending
  return same && one.key === other.key && one.body === other.body
}
export async function openedVault({ opened, vaults }: HeldVaults, row: VaultRow): Promise<HeldVault | null> {
  const box = vaults.get(row.id)
  if (box && same(box.row, row)) return box
  try {
    const key = await unwrapVaultKey(row.key, opened.pair, row.id)
    return { key, row, vault: vaultOf(row, await openVault(key, row.id, row.meta)) }
  } catch {
    return null
  }
}
async function itemHeld({ vaults, places }: Held, row: ItemRow): Promise<HeldItem | null> {
  const vault = vaults.get(row.vault)
  const box = places.get(refOf(row))
  if (row.deleted || !vault) return null
  if (box && sameItem(box.row, row)) return box
  const opened = await openedRow(vault.key, row)
  return opened && { key: opened.itemKey, row, item: itemOf(row, opened.envelope) }
}
function shownOf(vaults: Held['vaults'], places: Held['places']): Held['items'] {
  const items = new Map<string, HeldItem>()
  const own = (box: HeldItem) => isOwn(vaults.get(box.row.vault)?.vault)
  for (const box of places.values()) {
    const other = items.get(box.row.id)
    const isFirst = !other || (own(box) === own(other) ? box.row.vault < other.row.vault : own(box))
    if (isFirst) items.set(box.row.id, box)
  }
  return items
}
export async function heldWith(was: Held, rows: Rows): Promise<Held> {
  const vaults = new Map(was.vaults)
  for (const row of rows.vaults ?? []) {
    const box = row.deleted ? null : await openedVault(was, row)
    if (box) vaults.set(row.id, box)
    else vaults.delete(row.id)
  }
  const places = new Map([...was.places].filter(([, one]) => vaults.has(one.row.vault)))
  const now = { ...was, vaults, places }
  const opened = await Promise.all((rows.items ?? []).map(async (row) => ({ row, box: await itemHeld(now, row) })))
  for (const { row, box } of opened) {
    if (box) places.set(refOf(row), box)
    else places.delete(refOf(row))
  }
  return { ...now, items: shownOf(vaults, places) }
}
export async function rowsOn(rows: DeviceRows): Promise<Required<Rows>> {
  return { vaults: await rows.vaults(), items: await rows.items() }
}
function isAllHeld(held: Held, rows: Required<Rows>): boolean {
  const { vaults, places } = held
  return (
    rows.vaults.every((row) => row.deleted || vaults.has(row.id)) &&
    rows.items.every((row) => row.deleted || places.has(refOf(row)))
  )
}
export async function openedAll(rows: DeviceRows, opened: Opened): Promise<Held> {
  const all = await rowsOn(rows)
  const held = await heldWith(nothingHeld(opened), all)
  if (!isAllHeld(held, all)) log('warn', 'pass: some of what this device keeps could not be opened')
  return held
}
export async function unlockedAll(rows: DeviceRows, opened: Opened): Promise<{ opens: Held; change: Change }> {
  const opens = await openedAll(rows, opened)
  return { opens, change: await replacedKept(rows, opens) }
}
export async function openedVersions(
  rows: DeviceRows,
  held: Held,
  id: string,
): Promise<(Kept & { row: VersionRow })[]> {
  const versions = await rows.versions(id)
  const from = new Set(versions.map((one) => one.vault))
  const vaults = (await rows.vaults()).filter((one) => from.has(one.id))
  const boxes = new Map(await Promise.all(vaults.map(async (one) => [one.id, await openedVault(held, one)] as const)))
  const opened = await Promise.all(
    versions.map(async (row) => {
      const { at, refused } = row
      const box = boxes.get(row.vault)
      const isHere = held.items.get(id)?.row.vault === row.vault
      if (!box || (hidesPasswords(box.vault) && !isHere && !refused)) return []
      try {
        return [{ ...(await openVersion(box.key, row.vault, id, row.rev, row.key, row.body)), at, refused, row }]
      } catch {
        return []
      }
    }),
  )
  return opened.flat()
}
export async function openVersions(rows: DeviceRows, held: Held, id: string): Promise<Item[]> {
  const opened = await openedVersions(rows, held, id)
  return opened.map(({ row, envelope }) => itemOf(row, envelope))
}
export async function keptUnder(id: string, was: Kept, itemKey: Uint8Array<ArrayBuffer>): Promise<Kept> {
  const { at, refused } = was
  return { at, refused, itemKey, envelope: await attachmentsUnder(was.envelope, id, was.itemKey, itemKey) }
}
export function heldVault(held: HeldVaults, id: string, may?: (vault: Vault) => boolean): HeldVault {
  const box = held.vaults.get(id)
  if (!box) throw new Error('pass: no such vault')
  if (may && !may(box.vault)) throw new Error(NOT_YOUR_ROLE)
  return box
}
export function lastingIds(items: Iterable<ItemRow>, isGone: (vault: string) => boolean) {
  const after = Date.now() - KEPT_AFTER_DELETE
  const all = [...items]
  const live = new Set(all.flatMap((one) => (one.deleted ? [] : [one.id])))
  const back = all.filter((one) => one.deleted && one.at >= after && !live.has(one.id) && !isGone(one.vault))
  return { live, back: new Set(back.map((one) => one.id)) }
}
export function endedIds({ places }: Held, leaving: readonly ItemRef[]): string[] {
  const left = new Set(leaving.map(refOf))
  const live = new Set([...places.values()].flatMap(({ row }) => (left.has(refOf(row)) ? [] : [row.id])))
  return leaving.map((one) => one.id).filter((id) => !live.has(id))
}
export function editableItems(held: Held): HeldItem[] {
  return [...held.items.values()].filter((one) => mayEdit(held.vaults.get(one.row.vault)?.vault))
}
export function heldItem(held: Held, id: string): HeldItem {
  const box = held.items.get(id)
  if (!box) throw new Error('pass: no such item')
  return box
}
export async function sealPuts(rows: DeviceRows, held: Held, puts: readonly Put[]): Promise<Sealed> {
  const at = Date.now()
  const items: ItemRow[] = []
  const versions: VersionRow[] = []
  const made: Item[] = []
  for (const put of puts) {
    const { vault, id, fresh } = put
    const box = heldVault(held, vault, mayEdit)
    const was = held.items.get(id)
    const from = was && was.row.vault !== vault ? was : null
    if (from && held.places.has(refOf(put))) throw new Error('', { cause: 'pass: the item is in that vault already' })
    const prior = fresh || (was && !from) ? null : await rows.item(vault, id)
    const renewed = from && newKey()
    const envelope = from && renewed ? await attachmentsUnder(put.envelope, id, from.key, renewed) : put.envelope
    const { keyVersion } = box.row
    const rev = Math.max(prior?.rev ?? 0, was?.row.rev ?? 0) + 1
    const past = fresh ? 0 : Math.floor((await seenOf(rows, put)) ?? -1) + 1
    const sealing = { keyVersion, rev: nextRevOf(Math.max(rev, past), prior?.body ?? '', was?.row.body ?? '') }
    const sealed = await sealItem(box.key, vault, id, envelope, sealing, put.itemKey ?? renewed ?? was?.key)
    const row = pendingRow(put, { rev, keyVersion, at }, sealed)
    if (put.history) versions.push(...(await versionsOf(rows, box.key, put, put.history)))
    if (from) items.push(tombstoneOf(from.row, at))
    if (was && !same(was.item.content, envelope.content)) {
      const old = { envelope: envelopeOf(was.item), itemKey: was.key, at: was.row.at }
      versions.push(...(await versionsOf(rows, heldVault(held, was.row.vault).key, was.row, [old])))
    }
    items.push(row)
    made.push(itemOf(row, envelope))
  }
  return { change: { items, versions }, made }
}
