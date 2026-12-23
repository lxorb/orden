import { heldDatabase, within } from '../../../held-database/src/api'

const NAME = 'orden-wallpaper'
const STORE = 'picture'
export type Copy = 'source' | 'source-dark'
const held = heldDatabase(NAME, 1, (request) => request.result.createObjectStore(STORE))
const asked = <T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>) =>
  within(held, STORE, mode, (tx) => ask(tx.objectStore(STORE)))
export async function keepSource(picture: Blob, key: Copy): Promise<void> {
  try {
    await asked('readwrite', (store) => store.put(picture, key))
  } catch {
    await forgetSource(key)
  }
}
export async function keptSource(key: Copy): Promise<Blob | null> {
  try {
    const found: unknown = await asked('readonly', (store) => store.get(key))
    return found instanceof Blob ? found : null
  } catch {
    return null
  }
}
export async function forgetSource(key: Copy): Promise<void> {
  try {
    await asked('readwrite', (store) => store.delete(key))
  } catch {
    // Nothing kept is what was asked for.
  }
}
