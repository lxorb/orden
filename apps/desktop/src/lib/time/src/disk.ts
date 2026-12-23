import { heldDatabase, within } from '../../held-database/src/api'
import { alike, dirtyOf, type Key, keyOf, type Next, type Reached, type Row, written } from './ledger'
import { type Minute, minuteValue } from './minutes'

export interface TimeDisk {
  name: string
  rows(only?: readonly Key[]): Promise<Row[]>
  put(rows: readonly Row[], next?: Next, reached?: Reached): Promise<Row[]>
  cursor(): Promise<number>
  drop(rows: readonly Row[], minutesTo: number): Promise<void>
  minutes(from: number, to: number): Promise<Minute[]>
  keepMinutes(minutes: readonly Minute[], before: number): Promise<void>
  close(): void
}
const ROWS = 'rows'
const META = 'meta'
const MINUTES = 'minutes'
const CURSOR = 'cursor'
const nameFor = (owner: string | null): string => (owner === null ? 'orden-time' : `orden-time:${owner}`)
const cursorOf = (value: unknown): number => (typeof value === 'number' ? value : 0)
const rowOf = (value: unknown): Row | null => {
  if (typeof value !== 'object' || value === null) return null
  const { kind, id, value: held, dirty, at } = value as Record<string, unknown>
  if (typeof kind !== 'string' || typeof id !== 'string') return null
  return {
    kind,
    id,
    value: typeof held === 'object' && held !== null ? (held as Record<string, unknown>) : null,
    dirty: dirtyOf(dirty),
    at: typeof at === 'number' ? at : 0,
  }
}
function each<One extends Key>(store: IDBObjectStore, keys: readonly One[], then: (was: Row | null, one: One) => void) {
  for (const one of keys) {
    const read = store.get(keyOf(one))
    read.onsuccess = () => then(rowOf(read.result), one)
  }
}
export async function openTimeDisk(owner: string | null): Promise<TimeDisk> {
  const held = heldDatabase(nameFor(owner), 2, (request) => {
    const db = request.result
    if (!db.objectStoreNames.contains(ROWS)) db.createObjectStore(ROWS, { keyPath: 'key' })
    if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
    if (!db.objectStoreNames.contains(MINUTES)) db.createObjectStore(MINUTES, { keyPath: 'at' })
  })
  await held.transaction(META)
  return {
    name: nameFor(owner),
    rows: async (only) => {
      if (only) {
        return within(held, ROWS, 'readonly', (tx) => {
          const result: Row[] = []
          each(tx.objectStore(ROWS), only, (row) => row && result.push(row))
          return { result }
        })
      }
      const all = await within(held, ROWS, 'readonly', (tx) => tx.objectStore(ROWS).getAll())
      return all.map(rowOf).filter((one): one is Row => one !== null)
    },
    put: (rows, next = written, reached) =>
      within(held, [ROWS, META], 'readwrite', (tx) => {
        const store = tx.objectStore(ROWS)
        const result: Row[] = []
        const change = () =>
          each(store, rows, (was, one) => {
            const row = next(was, one)
            if (!row) return
            store.put({ ...row, key: keyOf(row) })
            result.push(row)
          })
        if (!reached) {
          change()
          return { result }
        }
        const meta = tx.objectStore(META)
        const read = meta.get(CURSOR)
        read.onsuccess = () => {
          if (cursorOf(read.result) !== reached.since) return
          meta.put(reached.cursor, CURSOR)
          change()
        }
        return { result }
      }),
    cursor: async () =>
      cursorOf(await within<unknown>(held, META, 'readonly', (tx) => tx.objectStore(META).get(CURSOR))),
    drop: (rows, minutesTo) =>
      within(held, [ROWS, MINUTES], 'readwrite', (tx) => {
        const store = tx.objectStore(ROWS)
        each(store, rows, (was, one) => was && alike(was, one) && store.delete(keyOf(one)))
        return tx.objectStore(MINUTES).delete(IDBKeyRange.upperBound(minutesTo))
      }),
    minutes: async (from, to) => {
      const range = IDBKeyRange.bound(from, to, false, true)
      const all = await within(held, MINUTES, 'readonly', (tx) => tx.objectStore(MINUTES).getAll(range))
      return all.map(minuteValue).filter((one): one is Minute => one !== null)
    },
    keepMinutes: (minutes, before) =>
      within(held, MINUTES, 'readwrite', (tx) => {
        const store = tx.objectStore(MINUTES)
        for (const minute of minutes) store.put(minute)
        return store.delete(IDBKeyRange.upperBound(before, true))
      }),
    close: () => held.close(),
  }
}
