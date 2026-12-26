import { inboxChangeOf } from '@orden/sync-core'
import { asked, askedAll, type DatabaseName, heldDatabase, newVersion, versionOf } from '../../held-database/src/api'
import { inTurn, isString, recordOf, windows } from '../../platform/src/api'
import { alike, type Kept, leaving, type TodoDisk } from './records'

const ITEMS = 'items'
const META = 'meta'
const CURSOR = 'cursor'
const nameFor = (owner: string | null): DatabaseName => (owner === null ? 'orden-todos' : `orden-todos:${owner}`)
const keptOf = (value: unknown): Kept | null => {
  if (typeof value !== 'object' || value === null) return null
  const { id, fields, stamps, dirty, base, sent } = value as Record<string, unknown>
  if (typeof id !== 'string' || typeof fields !== 'object' || fields === null) return null
  if (typeof stamps !== 'object' || stamps === null) return null
  return {
    id,
    fields: fields as Kept['fields'],
    stamps: stamps as Kept['stamps'],
    dirty: Array.isArray(dirty) ? dirty.filter((one): one is string => typeof one === 'string') : [],
    base: recordOf(base, isString),
    sent: inboxChangeOf(sent),
  }
}
export async function openTodoDisk(owner: string | null): Promise<TodoDisk> {
  const held = heldDatabase(nameFor(owner), 1, (request) => {
    const db = request.result
    if (!db.objectStoreNames.contains(ITEMS)) db.createObjectStore(ITEMS, { keyPath: 'id' })
    if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
  })
  await held.shape()
  return {
    items: async () => {
      const all = await held.within<unknown[]>(ITEMS, 'readonly', (rows) => rows.getAll())
      return all.map(keptOf).filter((one): one is Kept => one !== null)
    },
    put: async (changes, step, cursor) => {
      const landed = await held.within([ITEMS, META], 'readwrite', function* (rows, meta) {
        const were = yield* askedAll<unknown>(changes.map((change) => rows.get(change.id)))
        const result = changes.map((change, at) => step(keptOf(were[at]), change))
        for (const kept of result) rows.put(kept)
        if (cursor !== undefined) meta.put(cursor, CURSOR)
        if (changes.length) newVersion(meta)
        return result
      })
      if (changes.length) windows.ring('todos')
      return landed
    },
    sending: () =>
      held.within(ITEMS, 'readwrite', function* (rows) {
        const all: unknown[] = yield* asked(rows.getAll())
        const going = leaving(all.map(keptOf).filter((one): one is Kept => one !== null))
        for (const one of going) rows.put(one)
        return going.map((one) => one.sent)
      }),
    alone: (work) => inTurn(() => `orden:exchange:${nameFor(owner)}`, work),
    follow: (read) => windows.follow('todos', () => versionOf(held), read),
    cursor: async () => {
      const read = await held.within<unknown>(META, 'readonly', (meta) => meta.get(CURSOR))
      return typeof read === 'number' ? read : 0
    },
    drop: (items) =>
      held.within(ITEMS, 'readwrite', function* (rows) {
        const were = yield* askedAll<unknown>(items.map((item) => rows.get(item.id)))
        for (const [at, item] of items.entries()) if (alike(keptOf(were[at]), item)) rows.delete(item.id)
      }),
    close: () => held.close(),
  }
}
