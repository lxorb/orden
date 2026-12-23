import { unawaited } from '@orden/contracts'
import { account, api, ApiError, type SignIn, usage, whenSignedIn } from '../../accounts/src/api'
import { heldDatabase } from '../../held-database/src/api'
import { holdPicture, markPicture, picturesMoved } from '../../platform/src/api'

export interface Owed {
  hash: string
  type: string
  bytes: ArrayBuffer
  whose: string
  space?: string
}
const STORE = 'owed'
const database = heldDatabase('orden-pictures-owed', 1, (request) => {
  request.result.createObjectStore(STORE, { keyPath: 'hash' })
})
const WAITS = [2_000, 10_000, 30_000, 120_000, 600_000]
export const NOT_YET = 'Not uploaded yet. Orden keeps trying.'
export const FULL = 'Not uploaded, your storage is full. Orden keeps trying.'
const owing = new Map<string, Owed>()
const going = new Map<string, Promise<boolean>>()
let waits = 0
let clock: ReturnType<typeof setTimeout> | undefined
let resumed: Promise<void> | null = null
function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('the owed pictures could not be read'))
  })
}
async function owedStore(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return (await database.transaction(STORE, mode)).objectStore(STORE)
}
function hold(one: Owed): void {
  owing.set(one.hash, one)
  holdPicture(one.hash, new Blob([one.bytes], { type: one.type }))
}
async function everyOwed(): Promise<Owed[]> {
  try {
    return await done((await owedStore('readonly')).getAll() as IDBRequest<Owed[]>)
  } catch {
    return []
  }
}
async function write(change: (store: IDBObjectStore) => IDBRequest): Promise<boolean> {
  try {
    const store = await owedStore('readwrite')
    change(store)
    await committed(store.transaction)
    return true
  } catch {
    return false
  }
}
function committed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('the owed pictures could not be written'))
  })
}
const isFull = (error: unknown): boolean =>
  (error instanceof ApiError && error.status === 507) || (error instanceof Error && /out of space/i.test(error.message))
function carry(one: Owed): Promise<boolean> {
  const { me } = account
  if (!me || account.user?.id !== one.whose) return Promise.resolve(false)
  const already = going.get(one.hash)
  if (already) return already
  const trip = upload(one, me).finally(() => going.delete(one.hash))
  going.set(one.hash, trip)
  return trip
}
async function upload(one: Owed, me: SignIn): Promise<boolean> {
  try {
    await api.putBlob(me, one.hash, one.type, one.bytes, {}, one.space)
    owing.delete(one.hash)
    markPicture(one.hash, null)
    await write((store) => store.delete(one.hash))
    unawaited(usage.refresh())
    return true
  } catch (error) {
    const full = isFull(error)
    markPicture(one.hash, full ? FULL : NOT_YET)
    if (full) unawaited(usage.refresh())
    clearTimeout(clock)
    clock = setTimeout(() => carryAll(waits + 1), WAITS[Math.min(waits, WAITS.length - 1)])
    return false
  }
}
function carryAll(waited = 0): void {
  waits = waited
  for (const one of owing.values()) unawaited(carry(one))
}
export function carryOwed(): Promise<void> {
  resumed ??= (async () => {
    const owed = await everyOwed()
    for (const one of owed) hold(one)
    if (owed.length) picturesMoved()
    if ('addEventListener' in globalThis) globalThis.addEventListener('online', () => carryAll())
    whenSignedIn(() => carryAll())
  })()
  return resumed
}
function kept(one: Owed): Promise<boolean> {
  hold(one)
  void carryOwed()
  return write((store) => store.put(one))
}
export async function owe(one: Owed): Promise<boolean> {
  const written = await kept(one)
  unawaited(carry(one))
  return written
}
export async function oweLanded(one: Owed): Promise<boolean> {
  await kept(one)
  return carry(one)
}
