import { type DatabaseName, heldDatabase, within } from '../../held-database/src/api'
import { isRecord } from '../../platform/src/api'
import { alike, type Key, keyOf, type Next, type Reached, type Row, type Value } from './ledger'
import { type Minute, minuteValue } from './minutes'

export interface TimeDisk {
  name: string
  rows(only?: readonly Key[]): Promise<Row[]>
  put(rows: readonly Row[], next: Next, reached?: Reached): Promise<Row[]>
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
const nameFor = (owner: string | null): DatabaseName => (owner === null ? 'orden-time' : `orden-time:${owner}`)
const cursorOf = (value: unknown): number => (typeof value === 'number' ? value : 0)
const valueOf = (held: unknown): Value => (isRecord(held) ? held : null)
const beforeOf = (held: unknown): Value | undefined => (held === undefined ? undefined : valueOf(held))
const rowOf = (value: unknown): Row | null => {
  if (!isRecord(value)) return null
  const { kind, id, value: held, seq, own, dirty, at } = value
  if (typeof kind !== 'string' || typeof id !== 'string') return null
  return {
    kind,
    id,
    value: valueOf(held),
    seq: typeof seq === 'number' ? seq : 0,
    own: dirty ? (Array.isArray(own) ? own.map(beforeOf) : [undefined]) : null,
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
    put: (rows, next, reached) =>
      within(held, [ROWS, META], 'readwrite', (tx) => {
        const store = tx.objectStore(ROWS)
        const result: Row[] = []
        each(store, rows, (was, one) => {
          const row = next(was, one)
          if (!row) return
          store.put({ ...row, dirty: row.own ? 1 : 0, key: keyOf(row) })
          result.push(row)
        })
        if (reached) {
          const meta = tx.objectStore(META)
          const read = meta.get(CURSOR)
          read.onsuccess = () => cursorOf(read.result) === reached.since && meta.put(reached.cursor, CURSOR)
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
