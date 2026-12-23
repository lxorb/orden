import type { IndexedNote } from '@orden/scan/wire'
import { whole } from '../../held-database/src/api'

export interface IndexRow {
  id: string
  space: string
  docSeq: number
  scan: IndexedNote
}
const NOTES = 'notes'
const BY_SPACE = 'space'
const nameOf = (account: string) => `orden-index:${account}`
function database(account: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(nameOf(account), 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(NOTES, { keyPath: 'id' }).createIndex(BY_SPACE, 'space')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('the index would not open'))
  })
}
export interface IndexStore {
  of(space: string): Promise<IndexRow[]>
  put(rows: readonly IndexRow[]): Promise<void>
  remove(ids: readonly string[]): Promise<void>
  close(): void
}
export async function openIndex(account: string): Promise<IndexStore> {
  const db = await database(account)
  db.onversionchange = () => db.close()
  const change = async (work: (store: IDBObjectStore) => void) => {
    const transaction = db.transaction(NOTES, 'readwrite')
    await whole(transaction, () => work(transaction.objectStore(NOTES)))
  }
  return {
    of: (space) =>
      new Promise((resolve, reject) => {
        const request = db.transaction(NOTES, 'readonly').objectStore(NOTES).index(BY_SPACE).getAll(space)
        request.onsuccess = () => resolve(request.result as IndexRow[])
        request.onerror = () => reject(request.error ?? new Error('the index would not read'))
      }),
    put: (rows) => change((store) => rows.forEach((row) => store.put(row))),
    remove: (ids) => change((store) => ids.forEach((id) => store.delete(id))),
    close: () => db.close(),
  }
}
export function forgetIndex(account: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve()
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(nameOf(account))
    request.onsuccess = () => resolve()
    request.onerror = () => resolve()
    request.onblocked = () => resolve()
  })
}
