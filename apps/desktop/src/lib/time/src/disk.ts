import { asked, askedAll, type DatabaseName, heldDatabase, newVersion, versionOf } from '../../held-database/src/api'
import { type Following, isRecord, windows } from '../../platform/src/api'
import { alike, keyOf, type Next, type Reached, type Row, type Value } from './ledger'
import { type Minute, minuteValue } from './minutes'

export interface TimeDisk {
  rows(): Promise<Row[]>
  put(rows: readonly Row[], next: Next, reached?: Reached): Promise<Row[]>
  cursor(): Promise<number>
  drop(rows: readonly Row[], minutesTo: number): Promise<void>
  minutes(from: number, to: number): Promise<Minute[]>
  keepMinutes(minutes: readonly Minute[], before: number): Promise<void>
  follow(read: () => Promise<unknown>): Following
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
export async function openTimeDisk(owner: string | null, line = windows): Promise<TimeDisk> {
  const held = heldDatabase(nameFor(owner), 2, (request) => {
    const db = request.result
    if (!db.objectStoreNames.contains(ROWS)) db.createObjectStore(ROWS, { keyPath: 'key' })
    if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
    if (!db.objectStoreNames.contains(MINUTES)) db.createObjectStore(MINUTES, { keyPath: 'at' })
  })
  await held.shape()
  return {
    rows: async () => {
      const all = await held.within<unknown[]>(ROWS, 'readonly', (rows) => rows.getAll())
      return all.map(rowOf).filter((one): one is Row => one !== null)
    },
    put: async (rows, next, reached) => {
      const landed = await held.within([ROWS, META], 'readwrite', function* (store, meta) {
        const result: Row[] = []
        const were = yield* askedAll<unknown>(rows.map((one) => store.get(keyOf(one))))
        for (const [at, one] of rows.entries()) {
          const row = next(rowOf(were[at]), one)
          if (!row) continue
          store.put({ ...row, dirty: row.own ? 1 : 0, key: keyOf(row) })
          result.push(row)
        }
        if (reached) {
          const at = cursorOf(yield* asked(meta.get(CURSOR)))
          if (at === reached.since) meta.put(reached.cursor, CURSOR)
        }
        if (rows.length) newVersion(meta)
        return result
      })
      if (landed.length) line.ring('time')
      return landed
    },
    follow: (read) => line.follow('time', () => versionOf(held), read),
    cursor: async () => cursorOf(await held.within<unknown>(META, 'readonly', (meta) => meta.get(CURSOR))),
    drop: (rows, minutesTo) =>
      held.within([ROWS, MINUTES], 'readwrite', function* (store, minutes) {
        const were = (yield* askedAll<unknown>(rows.map((one) => store.get(keyOf(one))))).map(rowOf)
        for (const [at, one] of rows.entries()) {
          const was = were[at]
          if (was && alike(was, one)) store.delete(keyOf(one))
        }
        minutes.delete(IDBKeyRange.upperBound(minutesTo))
      }),
    minutes: async (from, to) => {
      const range = IDBKeyRange.bound(from, to, false, true)
      const all = await held.within<unknown[]>(MINUTES, 'readonly', (minutes) => minutes.getAll(range))
      return all.map(minuteValue).filter((one): one is Minute => one !== null)
    },
    keepMinutes: (minutes, before) =>
      held.within(MINUTES, 'readwrite', (store) => {
        for (const minute of minutes) store.put(minute)
        store.delete(IDBKeyRange.upperBound(before, true))
      }),
    close: () => held.close(),
  }
}
