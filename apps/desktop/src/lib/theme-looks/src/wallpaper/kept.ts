import { quietly } from '../../../platform/src/api'
import { asked, heldDatabase } from '../../../held-database/src/api'

const NAME = 'orden-wallpaper'
const STORE = 'picture'
const held = heldDatabase(NAME, 1, (request) => request.result.createObjectStore(STORE))
export async function keepSource(picture: Blob, key: string): Promise<void> {
  await held.within(STORE, 'readwrite', (store) => store.add(picture, key))
}
export async function keptSource(key: string): Promise<Blob | null> {
  try {
    const found: unknown = await held.within<unknown>(STORE, 'readonly', (store) => store.get(key))
    return found instanceof Blob ? found : null
  } catch (error: unknown) {
    quietly(error)
    return null
  }
}
export async function forgetOthers(named: readonly unknown[]): Promise<void> {
  await held
    .within(STORE, 'readwrite', function* (store) {
      for (const key of yield* asked(store.getAllKeys())) if (!named.includes(key)) store.delete(key)
    })
    .catch(quietly)
}
export async function forgetSource(key: string): Promise<void> {
  await held.within(STORE, 'readwrite', (store) => store.delete(key)).catch(quietly)
}
