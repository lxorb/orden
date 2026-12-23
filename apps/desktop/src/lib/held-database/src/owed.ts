import { heldDatabase } from './held-database'

const STORE = 'owed'
const BY = 'by'
export interface OwedRow<T> {
  at: number
  value: T
}
const database = heldDatabase('orden-owed', 1, (request) => {
  const rows = request.result.createObjectStore(STORE, { keyPath: 'at', autoIncrement: true })
  rows.createIndex(BY, BY, { unique: true })
})
async function within<T>(mode: IDBTransactionMode, run: (rows: IDBObjectStore) => T): Promise<T> {
  const tx = await database.transaction(STORE, mode)
  return new Promise((resolve, reject) => {
    const ran = run(tx.objectStore(STORE))
    tx.oncomplete = () => resolve(ran)
    tx.onabort = () => reject(tx.error ?? new Error('what is owed could not be kept'))
  })
}
export function owed<T>(kind: string) {
  return {
    owe: async (who: string, key: string, value: T): Promise<void> => {
      const by = [kind, who, key]
      await within('readwrite', (rows) => {
        const was = rows.index(BY).getKey(by)
        was.onsuccess = () => {
          if (was.result !== undefined) rows.delete(was.result)
          rows.add({ by, value })
        }
      })
    },
    of: async (who: string): Promise<OwedRow<T>[]> => {
      const range = IDBKeyRange.bound([kind, who], [kind, who, []])
      const found = await within('readonly', (rows) => rows.index(BY).getAll(range) as IDBRequest<OwedRow<T>[]>)
      return found.result.sort((a, b) => a.at - b.at)
    },
    paid: async (paid: readonly OwedRow<T>[]): Promise<void> => {
      await within('readwrite', (rows) => {
        for (const { at } of paid) rows.delete(at)
      })
    },
  }
}
