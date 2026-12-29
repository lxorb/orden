import {
  asked,
  askedAll,
  dropDatabase,
  heldDatabase,
  newVersion,
  type Steps,
  versionOf,
} from '../../held-database/src/api'
import { inTurn, isRecord, windows } from '../../platform/src/api'
import type { DeviceSeal } from '@orden/pass/device'
import { kdfParamsIn } from '@orden/pass/kdf'
import { keyringIn, type Keyring } from '@orden/pass/keyring'
import { count, nullable, type Of, only, orNull, refused, shaped, string } from '@orden/pass/shape'
import type { Role } from '@orden/pass/types'
import type { Accepted, Handover, KeyProof } from '@orden/pass/wire'
import { metaOf } from './synced'

const NAME = 'orden-pass'
const VERSION = 2
const THIS = 'this'
const KEPT_VERSIONS = 30
const TURN = 'orden:pass'
const PATIENCE = 10_000
export const KEPT_AFTER_DELETE = 30 * 24 * 60 * 60 * 1000
export interface KeyringRow {
  keyring: Keyring
  rev: number
  pending: boolean
}
export interface VaultRow {
  id: string
  rev: number
  meta: string
  key: string
  keyVersion: number
  role: Role
  owner: string
  members: number
  pending: boolean
  deleted: boolean
  proof?: KeyProof | null
  accepted?: Accepted | null
  handovers?: Handover[]
  renew?: true
}
export interface ItemRow {
  vault: string
  id: string
  rev: number
  key: string
  body: string
  keyVersion: number
  at: number
  pending: boolean
  deleted: boolean
}
export interface VersionRow {
  vault: string
  id: string
  rev: number
  key: string
  body: string
  at: number
  refused?: true
}
export interface ItemRef {
  vault: string
  id: string
}
export function refOf({ vault, id }: ItemRef): string {
  return `${vault}\n${id}`
}
export interface FilePartRow {
  item: string
  file: string
  part: number
  parts: number
  bytes: Uint8Array<ArrayBuffer>
}
export type Meta = readonly [key: string, value: unknown]
export function valueAfter(now: unknown, value: unknown): unknown {
  return typeof value === 'function' ? (value as (now: unknown) => unknown)(now) : value
}
export interface Change {
  keyring?: KeyringRow
  device?: null
  vaults?: VaultRow[]
  items?: ItemRow[]
  versions?: VersionRow[]
  dropVersions?: string[]
  files?: FilePartRow[]
  dropFiles?: { item: string; file?: string }[]
  meta?: Meta[]
}
export interface Done<T> {
  change?: Change
  answer: T
}
const STORES = {
  keyring: null,
  device: null,
  vaults: 'id',
  items: ['vault', 'id'],
  versions: ['vault', 'id', 'rev'],
  meta: null,
  files: ['item', 'file', 'part'],
}
type StoreName = keyof typeof STORES
type VersionKey = [vault: string, id: string, rev: number]
const ALL = Object.keys(STORES) as StoreName[]
const database = heldDatabase(NAME, VERSION, ({ result: db }) => {
  for (const name of ALL) {
    if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: STORES[name] })
  }
})
function read<T>(name: StoreName, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return database.within(name, 'readonly', ask)
}
function put(store: IDBObjectStore, value: unknown, key: string): void {
  if (value === null) store.delete(key)
  else store.put(value, key)
}
function versionsOf(vault: string, id: string): IDBKeyRange {
  return IDBKeyRange.bound([vault, id, -Infinity], [vault, id, Infinity])
}
const deviceRowIn = orNull(
  shaped({
    seal: shaped({
      way: only((value): value is DeviceSeal['way'] => value === 'device' || value === 'pin'),
      salt: nullable(string),
      sealed: string,
      tries: count,
    }),
    kdf: (value) => kdfParamsIn(value) ?? refused(),
  }),
)
export type DeviceRow = Of<typeof deviceRowIn>
export async function readKeyring(): Promise<KeyringRow | null> {
  const row: unknown = await read('keyring', (store) => store.get(THIS))
  if (!isRecord(row)) return null
  const keyring = keyringIn(row.keyring)
  if (keyring === null || typeof row.rev !== 'number') return null
  return { keyring, rev: row.rev, pending: row.pending === true }
}
export async function readDevice(): Promise<DeviceRow | null> {
  return deviceRowIn(await read('device', (store) => store.get(THIS)))
}
export async function writeDevice(row: DeviceRow | null): Promise<void> {
  await database.within('device', 'readwrite', (store) => put(store, row, THIS))
}
function pinTries(next: (seal: DeviceSeal) => number | null): Promise<DeviceRow | null> {
  return database.within('device', 'readwrite', function* (store) {
    const found = deviceRowIn(yield* asked(store.get(THIS)))
    const tries = found?.seal.way === 'pin' ? next(found.seal) : null
    if (!found || tries === null) return found
    const row = { ...found, seal: { ...found.seal, tries } }
    store.put(row, THIS)
    return row
  })
}
export function spendPinTry(): Promise<DeviceRow | null> {
  return pinTries((seal) => seal.tries + 1)
}
export function clearPinTries(sealed: string): Promise<DeviceRow | null> {
  return pinTries((seal) => (seal.sealed === sealed ? 0 : null))
}
export async function readVaults(): Promise<VaultRow[]> {
  return (await read('vaults', (store) => store.getAll())) as VaultRow[]
}
export async function readItems(): Promise<ItemRow[]> {
  return (await read('items', (store) => store.getAll())) as ItemRow[]
}
export async function readItem(vault: string, id: string): Promise<ItemRow | null> {
  const row = (await read('items', (store) => store.get([vault, id]))) as ItemRow | undefined
  return row ?? null
}
export function newestFirst(rows: readonly VersionRow[]): VersionRow[] {
  return [...rows].sort((a, b) => b.rev - a.rev || b.at - a.at)
}
export async function readVersions(id: string): Promise<VersionRow[]> {
  const rows = await database.within(['vaults', 'versions'], 'readonly', function* (vaults, versions) {
    const all = yield* asked(vaults.getAllKeys())
    return yield* askedAll(all.map((vault) => versions.getAll(versionsOf(vault as string, id))))
  })
  return newestFirst(rows.flat() as VersionRow[])
}
export async function readMeta(key: string): Promise<unknown> {
  return await read('meta', (store) => store.get(key))
}
export async function changeMeta(key: string, make: (now: unknown) => unknown): Promise<void> {
  await database.within('meta', 'readwrite', function* (store) {
    put(store, make(yield* asked(store.get(key))), key)
  })
}
function partsOf(item: string, file?: string): IDBKeyRange {
  return file === undefined
    ? IDBKeyRange.bound([item], [item, []])
    : IDBKeyRange.bound([item, file, -Infinity], [item, file, Infinity])
}
export async function readFileParts(item: string, file: string): Promise<FilePartRow[]> {
  return (await read('files', (store) => store.getAll(partsOf(item, file)))) as FilePartRow[]
}
export async function writeFileParts(rows: readonly FilePartRow[]): Promise<void> {
  await database.within('files', 'readwrite', (store) => {
    for (const row of rows) store.put(row)
  })
}
function write({ keyring, versions = [], ...change }: Change): Promise<void> {
  return database.within(ALL, 'readwrite', function* (...stores) {
    const at = Object.fromEntries(stores.map((store) => [store.name, store])) as Record<StoreName, IDBObjectStore>
    newVersion(at.meta)
    if (keyring) put(at.keyring, keyring, THIS)
    if (change.device === null) put(at.device, null, THIS)
    for (const row of change.vaults ?? []) at.vaults.put(row)
    for (const row of change.items ?? []) at.items.put(row)
    const kept = function* (ids: ReadonlySet<string>): Steps<VersionKey[]> {
      const keys = ids.size ? ((yield* asked(at.versions.getAllKeys())) as VersionKey[]) : []
      return keys.filter(([, id]) => ids.has(id))
    }
    for (const key of yield* kept(new Set(change.dropVersions))) at.versions.delete(key)
    for (const row of versions) at.versions.put(row)
    for (const { item, file } of change.dropFiles ?? []) at.files.delete(partsOf(item, file))
    for (const row of change.files ?? []) at.files.put(row)
    for (const [key, value] of metaOf(change)) put(at.meta, valueAfter(yield* asked(at.meta.get(key)), value), key)
    const written = new Set(versions.map((row) => row.id))
    const keys = (yield* kept(written)).sort((a, b) => b[2] - a[2])
    for (const id of written) {
      for (const key of keys.filter((one) => one[1] === id).slice(KEPT_VERSIONS)) at.versions.delete(key)
    }
  })
}
function isEmpty(change: Change): boolean {
  return Object.values(change).every((one) => Array.isArray(one) && one.length === 0)
}
export const passVersion = (): Promise<unknown> => versionOf(database)
export async function settled(turn: Promise<unknown>): Promise<void> {
  await turn.catch(() => undefined)
}
type Keep = (change: Change) => Promise<void>
export async function inPassTurn<T extends { change?: Change }>(run: (keep: Keep) => Promise<T>): Promise<T> {
  return await inTurn(
    () => TURN,
    async (turn) => {
      const keep = async (change: Change) => {
        if (isEmpty(change)) return
        await turn.write(() => write(change))
        windows.ring('pass')
      }
      const done = await run(keep)
      await keep(done.change ?? {})
      return done
    },
    PATIENCE,
  )
}
export function forgetLocal(): Promise<void> {
  database.close()
  return dropDatabase(NAME)
}
