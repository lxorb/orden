import { heldDatabase, within } from '../../held-database/src/api'
import type { Row } from './ledger'
import { type Minute, minuteValue } from './minutes'

export interface TimeDisk {
  name: string
  rows(): Promise<Row[]>
  put(rows: readonly Row[]): Promise<void>
  read(key: string): Promise<unknown>
  keep(key: string, value: unknown): Promise<void>
  clear(): Promise<void>
  minutes(from: number, to: number): Promise<Minute[]>
  keepMinutes(minutes: readonly Minute[], before: number): Promise<void>
  close(): void
}
const ROWS = 'rows'
const META = 'meta'
const MINUTES = 'minutes'
const nameFor = (owner: string | null): string => (owner === null ? 'orden-time' : `orden-time:${owner}`)
const rowOf = (value: unknown): Row | null => {
  if (typeof value !== 'object' || value === null) return null
  const { kind, id, value: held, dirty, at } = value as Record<string, unknown>
  if (typeof kind !== 'string' || typeof id !== 'string') return null
  return {
    kind,
    id,
    value: typeof held === 'object' && held !== null ? (held as Record<string, unknown>) : null,
    dirty: typeof dirty === 'number' ? dirty : 0,
    at: typeof at === 'number' ? at : 0,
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
    rows: async () => {
      const all = await within(held, ROWS, 'readonly', (tx) => tx.objectStore(ROWS).getAll())
      return all.map(rowOf).filter((one): one is Row => one !== null)
    },
    put: async (rows) => {
      if (!rows.length) return
      await within(held, ROWS, 'readwrite', (tx) => {
        const store = tx.objectStore(ROWS)
        for (const row of rows) store.put({ ...row, key: `${row.kind}\u0000${row.id}` })
        return { result: undefined }
      })
    },
    read: (key) => within<unknown>(held, META, 'readonly', (tx) => tx.objectStore(META).get(key)),
    keep: async (key, value) => {
      await within(held, META, 'readwrite', (tx) => tx.objectStore(META).put(value, key))
    },
    clear: () =>
      within(held, [ROWS, META, MINUTES], 'readwrite', (tx) => {
        tx.objectStore(ROWS).clear()
        tx.objectStore(META).clear()
        return tx.objectStore(MINUTES).clear()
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
