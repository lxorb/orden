import { asked, databasesHere, existingDatabase, type HeldDatabase, heldDatabase } from '../../held-database/src/api'
import { quietly } from '../../platform/src/api'

interface IndexShape {
  name: string
  keyPath: string | string[]
  unique: boolean
  multiEntry: boolean
}
interface StoreDump {
  name: string
  keyPath: string | string[] | null
  autoIncrement: boolean
  indexes: IndexShape[]
  keys: IDBValidKey[]
  values: unknown[]
}
export interface DatabaseDump {
  name: string
  version: number
  stores: StoreDump[]
}
export const opened = (name: string, version: number, shape: DatabaseDump): HeldDatabase =>
  heldDatabase(
    () => Promise.resolve(name),
    version,
    (request) => shaped(request, shape),
  )
export const versionsHere = (): Promise<ReadonlyMap<string, number>> =>
  databasesHere().catch((error: unknown) => {
    quietly(error)
    return new Map()
  })
export async function dump(name: string): Promise<DatabaseDump | null> {
  const db = await existingDatabase(name)
  if (!db) return null
  try {
    const { version, stores: names } = await db.shape()
    if (names.length === 0) return { name, version, stores: [] }
    const stores = await db.within(names, 'readonly', function* (...all) {
      const dumped: StoreDump[] = []
      for (const store of all) {
        const { name, keyPath, autoIncrement } = store
        const indexes = [...store.indexNames].map((one) => {
          const { name, keyPath, unique, multiEntry } = store.index(one)
          return { name, keyPath, unique, multiEntry }
        })
        const keys = yield* asked(store.getAllKeys())
        const values: unknown[] = yield* asked(store.getAll())
        dumped.push({ name, keyPath, autoIncrement, indexes, keys, values })
      }
      return dumped
    })
    return { name, version, stores }
  } finally {
    db.close()
  }
}
function shaped(request: IDBOpenDBRequest, database: DatabaseDump): void {
  const db = request.result
  const change = request.transaction
  for (const shape of database.stores) {
    const store = db.objectStoreNames.contains(shape.name)
      ? change?.objectStore(shape.name)
      : db.createObjectStore(shape.name, {
          keyPath: shape.keyPath,
          autoIncrement: shape.autoIncrement,
        })
    for (const index of shape.indexes) {
      if (store && !store.indexNames.contains(index.name)) {
        store.createIndex(index.name, index.keyPath, {
          unique: index.unique,
          multiEntry: index.multiEntry,
        })
      }
    }
  }
}
