import { inTurn, isRecord } from '../../platform/src/api'
import type { DeviceSeal } from '@orden/pass/device'
import { kdfParamsIn, type KdfParams } from '@orden/pass/kdf'
import { keyringIn, type Keyring } from '@orden/pass/keyring'
import type { Role } from '@orden/pass/types'
import type { Accepted, Handover, KeyProof } from '@orden/pass/wire'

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
export interface DeviceRow {
  seal: DeviceSeal
  kdf: KdfParams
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
export interface Change {
  keyring?: KeyringRow
  device?: null
  vaults?: VaultRow[]
  items?: ItemRow[]
  versions?: VersionRow[]
  dropVersions?: ItemRef[]
  files?: FilePartRow[]
  dropFiles?: { item: string; file?: string }[]
  meta?: Meta[]
}
export interface Done<T> {
  change?: Change
  answer: T
}
type StoreName = 'keyring' | 'device' | 'vaults' | 'items' | 'versions' | 'meta' | 'files'
let opening: Promise<IDBDatabase> | null = null
function database(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      const has = (name: StoreName) => db.objectStoreNames.contains(name)
      if (!has('keyring')) db.createObjectStore('keyring')
      if (!has('device')) db.createObjectStore('device')
      if (!has('vaults')) db.createObjectStore('vaults', { keyPath: 'id' })
      if (!has('items')) db.createObjectStore('items', { keyPath: ['vault', 'id'] })
      if (!has('versions')) db.createObjectStore('versions', { keyPath: ['vault', 'id', 'rev'] })
      if (!has('meta')) db.createObjectStore('meta')
      if (!has('files')) db.createObjectStore('files', { keyPath: ['item', 'file', 'part'] })
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        opening = null
      }
      resolve(db)
    }
    request.onerror = () => {
      opening = null
      reject(request.error ?? new Error('pass: the device store could not be opened'))
    }
  })
  return opening
}
function answer<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('pass: the device store failed'))
  })
}
function finished(change: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    change.oncomplete = () => resolve()
    change.onerror = () => reject(change.error ?? new Error('pass: the device store failed'))
    change.onabort = () => reject(change.error ?? new Error('pass: a write was abandoned'))
  })
}
async function read<T>(name: StoreName, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database()
  return await answer(ask(db.transaction(name, 'readonly').objectStore(name)))
}
async function together(names: StoreName[], run: (store: (name: StoreName) => IDBObjectStore) => void): Promise<void> {
  const db = await database()
  const writing = db.transaction(names, 'readwrite')
  const done = finished(writing)
  try {
    run((name) => writing.objectStore(name))
  } catch (error) {
    writing.abort()
    await done.catch(() => undefined)
    throw error
  }
  await done
}
function changed(name: StoreName, run: (store: IDBObjectStore) => void): Promise<void> {
  return together([name], (store) => run(store(name)))
}
function put(store: IDBObjectStore, value: unknown, key: string): void {
  if (value === null) store.delete(key)
  else store.put(value, key)
}
function versionsOf(vault: string, id: string): IDBKeyRange {
  return IDBKeyRange.bound([vault, id, -Infinity], [vault, id, Infinity])
}
function deviceSealIn(value: unknown): DeviceSeal | null {
  if (!isRecord(value)) return null
  const { way, salt, sealed, tries } = value
  if (way !== 'device' && way !== 'pin') return null
  if (!(salt === null || typeof salt === 'string') || typeof sealed !== 'string') return null
  if (typeof tries !== 'number' || !Number.isInteger(tries) || tries < 0) return null
  return { way, salt, sealed, tries }
}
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
  await changed('device', (store) => put(store, row, THIS))
}
function deviceRowIn(row: unknown): DeviceRow | null {
  if (!isRecord(row)) return null
  const seal = deviceSealIn(row.seal)
  const kdf = kdfParamsIn(row.kdf)
  return seal === null || kdf === null ? null : { seal, kdf }
}
async function pinTries(next: (seal: DeviceSeal) => number | null): Promise<DeviceRow | null> {
  let row: DeviceRow | null = null
  await changed('device', (store) => {
    const reading = store.get(THIS)
    reading.onsuccess = () => {
      const found = deviceRowIn(reading.result)
      row = found
      const tries = found?.seal.way === 'pin' ? next(found.seal) : null
      if (!found || tries === null) return
      row = { ...found, seal: { ...found.seal, tries } }
      store.put(row, THIS)
    }
  })
  return row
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
export async function readVersions(vault: string, id: string): Promise<VersionRow[]> {
  const rows = (await read('versions', (store) => store.getAll(versionsOf(vault, id)))) as VersionRow[]
  return rows.reverse()
}
export async function readMeta(key: string): Promise<unknown> {
  return await read('meta', (store) => store.get(key))
}
export async function changeMeta(key: string, make: (now: unknown) => unknown): Promise<void> {
  await changed('meta', (store) => {
    const reading = store.get(key)
    reading.onsuccess = () => put(store, make(reading.result), key)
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
  await changed('files', (store) => {
    for (const row of rows) store.put(row)
  })
}
function prune(store: IDBObjectStore, ref: ItemRef): void {
  const keys = store.getAllKeys(versionsOf(ref.vault, ref.id))
  keys.onsuccess = () => {
    const extra = keys.result.length - KEPT_VERSIONS
    for (const key of keys.result.slice(0, Math.max(0, extra))) store.delete(key)
  }
}
function write({ keyring, versions = [], ...change }: Change): Promise<void> {
  return together(['keyring', 'device', 'vaults', 'items', 'versions', 'files', 'meta'], (store) => {
    if (keyring) put(store('keyring'), keyring, THIS)
    if (change.device === null) put(store('device'), null, THIS)
    for (const row of change.vaults ?? []) store('vaults').put(row)
    for (const row of change.items ?? []) store('items').put(row)
    for (const ref of change.dropVersions ?? []) store('versions').delete(versionsOf(ref.vault, ref.id))
    for (const row of versions) store('versions').put(row)
    const touched = new Map(versions.map((row) => [refOf(row), row]))
    for (const ref of touched.values()) prune(store('versions'), ref)
    for (const { item, file } of change.dropFiles ?? []) store('files').delete(partsOf(item, file))
    for (const row of change.files ?? []) store('files').put(row)
    for (const [key, value] of change.meta ?? []) put(store('meta'), value, key)
  })
}
function isEmpty(change: Change): boolean {
  return Object.values(change).every((one) => Array.isArray(one) && one.length === 0)
}
const others = typeof BroadcastChannel === 'function' ? new BroadcastChannel(TURN) : null
export function onWrittenElsewhere(run: () => void): void {
  others?.addEventListener('message', run)
}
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
        others?.postMessage(null)
      }
      const done = await run(keep)
      await keep(done.change ?? {})
      return done
    },
    PATIENCE,
  )
}
async function closeLocal(): Promise<void> {
  const was = opening
  opening = null
  if (was) (await was.catch(() => null))?.close()
}
export async function forgetLocal(): Promise<void> {
  await closeLocal()
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('pass: the device store stayed'))
  })
}
