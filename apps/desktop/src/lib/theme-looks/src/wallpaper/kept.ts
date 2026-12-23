import { heldDatabase, within } from '../../../held-database/src/api'

const NAME = 'orden-wallpaper'
const STORE = 'picture'
const held = heldDatabase(NAME, 1, (request) => request.result.createObjectStore(STORE))
const asked = <T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>) =>
  within(held, STORE, mode, (tx) => ask(tx.objectStore(STORE)))
export async function keepSource(picture: Blob, key: string): Promise<void> {
  await asked('readwrite', (store) => store.add(picture, key))
}
export async function keptSource(key: string): Promise<Blob | null> {
  try {
    const found: unknown = await asked('readonly', (store) => store.get(key))
    return found instanceof Blob ? found : null
  } catch {
    return null
  }
}
export async function forgetOthers(named: readonly (string | null)[]): Promise<void> {
  await asked('readwrite', (store) => {
    const keys = store.getAllKeys()
    keys.onsuccess = () => {
      for (const key of keys.result) if (!named.includes(String(key))) store.delete(key)
    }
    return keys
  }).catch(() => undefined)
}
export async function forgetSource(key: string): Promise<void> {
  try {
    await asked('readwrite', (store) => store.delete(key))
  } catch {
    // Nothing kept is what was asked for.
  }
}
