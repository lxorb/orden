import { heldDatabase, within } from '../../../held-database/src/api'

const NAME = 'orden-wallpaper'
const STORE = 'picture'
export type Copy = 'source' | 'source-dark'
const held = heldDatabase(NAME, 1, (request) => request.result.createObjectStore(STORE))
const asked = <T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>) =>
  within(held, STORE, mode, (tx) => ask(tx.objectStore(STORE)))
export async function keepSource(picture: Blob, key: Copy = 'source'): Promise<boolean> {
  try {
    await asked('readwrite', (store) => store.put(picture, key))
    return true
  } catch {
    return false
  }
}
export async function keptSource(key: Copy = 'source'): Promise<Blob | null> {
  try {
    const found: unknown = await asked('readonly', (store) => store.get(key))
    return found instanceof Blob ? found : null
  } catch {
    return null
  }
}
export async function forgetSource(key: Copy = 'source'): Promise<void> {
  try {
    await asked('readwrite', (store) => store.delete(key))
  } catch {
    // Nothing kept is what was asked for.
  }
}
