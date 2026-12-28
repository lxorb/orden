import { unawaited } from '@orden/contracts'
import { account, api, ApiError, type SignIn, usage, whenSignedIn } from '../../accounts/src/api'
import { ANSWERS_WITHIN, heldDatabase } from '../../held-database/src/api'
import { holdPicture, markPicture, picturesMoved, retrying } from '../../platform/src/api'

export interface Owed {
  hash: string
  type: string
  bytes: ArrayBuffer
  whose: string
  space?: string
}
const STORE = 'owed'
const opened = (answersWithin?: number) =>
  heldDatabase(
    'orden-pictures-owed',
    1,
    (request) => request.result.createObjectStore(STORE, { keyPath: 'hash' }),
    answersWithin,
  )
const database = opened()
const hurried = opened(ANSWERS_WITHIN)
const MOST_WAIT = 600_000
const WAITS = { first: 2_000, most: MOST_WAIT }
const FULL_WAITS = { first: MOST_WAIT, most: MOST_WAIT }
export const NOT_YET = 'Not uploaded yet. Orden keeps trying.'
export const FULL = 'Not uploaded, your storage is full. Orden keeps trying.'
const owing = new Map<string, Owed>()
const going = new Map<string, Promise<boolean>>()
const retry = retrying(carryAll)
let resumed: Promise<void> | null = null
function hold(one: Owed): void {
  owing.set(one.hash, one)
  holdPicture(one.hash, new Blob([one.bytes], { type: one.type }))
}
async function everyOwed(): Promise<Owed[]> {
  try {
    return await database.within<Owed[]>(STORE, 'readonly', (rows) => rows.getAll())
  } catch {
    return []
  }
}
async function write(change: (store: IDBObjectStore) => IDBRequest): Promise<boolean> {
  try {
    await hurried.within(STORE, 'readwrite', change)
    return true
  } catch {
    return false
  }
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
    if (!owing.size) retry.rest()
    markPicture(one.hash, null)
    await write((store) => store.delete(one.hash))
    unawaited(usage.refresh())
    return true
  } catch (error) {
    const full = isFull(error)
    markPicture(one.hash, full ? FULL : NOT_YET)
    if (full) unawaited(usage.refresh())
    retry.again(full ? FULL_WAITS : WAITS)
    return false
  }
}
function carryAll(): void {
  for (const one of owing.values()) unawaited(carry(one))
}
export function carryOwed(): Promise<void> {
  resumed ??= (async () => {
    const owed = await everyOwed()
    for (const one of owed) hold(one)
    if (owed.length) picturesMoved()
    whenSignedIn(retry.now)
  })()
  return resumed
}
function kept(one: Owed): Promise<boolean> {
  hold(one)
  unawaited(carryOwed())
  return write((store) => store.put(one))
}
export async function owe(one: Owed): Promise<{ landed: Promise<boolean> } | null> {
  const written = kept(one)
  const landed = carry(one)
  return (await written) || (await landed) ? { landed } : null
}
