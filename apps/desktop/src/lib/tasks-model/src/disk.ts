import { heldDatabase, within } from '../../held-database/src/api'
import { type Kept, keptOver, type TodoDisk } from './records'

const ITEMS = 'items'
const META = 'meta'
const CURSOR = 'cursor'
const nameFor = (owner: string | null): string => (owner === null ? 'orden-todos' : `orden-todos:${owner}`)
const keptOf = (value: unknown): Kept | null => {
  if (typeof value !== 'object' || value === null) return null
  const { id, fields, stamps, dirty } = value as Record<string, unknown>
  if (typeof id !== 'string' || typeof fields !== 'object' || fields === null) return null
  if (typeof stamps !== 'object' || stamps === null) return null
  return {
    id,
    fields: fields as Kept['fields'],
    stamps: stamps as Kept['stamps'],
    dirty: Array.isArray(dirty) ? dirty.filter((one): one is string => typeof one === 'string') : [],
  }
}
export async function openTodoDisk(owner: string | null): Promise<TodoDisk> {
  const held = heldDatabase(nameFor(owner), 1, (request) => {
    const db = request.result
    if (!db.objectStoreNames.contains(ITEMS)) db.createObjectStore(ITEMS, { keyPath: 'id' })
    if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
  })
  await held.transaction(META)
  return {
    items: async () => {
      const all = await within(held, ITEMS, 'readonly', (tx) => tx.objectStore(ITEMS).getAll())
      return all.map(keptOf).filter((one): one is Kept => one !== null)
    },
    put: async (items) => {
      if (!items.length) return []
      return within(held, ITEMS, 'readwrite', (tx) => {
        const store = tx.objectStore(ITEMS)
        const result: Kept[] = []
        for (const item of items) {
          const read = store.get(item.id)
          read.onsuccess = () => {
            const kept = keptOver(keptOf(read.result) ?? undefined, item)
            store.put(kept)
            result.push(kept)
          }
        }
        return { result }
      })
    },
    cursor: async () => {
      const read = await within<unknown>(held, META, 'readonly', (tx) => tx.objectStore(META).get(CURSOR))
      return typeof read === 'number' ? read : 0
    },
    keepCursor: async (cursor) => {
      await within(held, META, 'readwrite', (tx) => tx.objectStore(META).put(cursor, CURSOR))
    },
    clear: () =>
      within(held, [ITEMS, META], 'readwrite', (tx) => {
        tx.objectStore(ITEMS).clear()
        return tx.objectStore(META).clear()
      }),
    close: () => held.close(),
  }
}
