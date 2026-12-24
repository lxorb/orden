import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { heldDatabase, within } from '../src/api'

type Held = ReturnType<typeof heldDatabase>
const answered = (request: IDBRequest) => new Promise((resolve) => (request.onsuccess = resolve))
function deletedElsewhere(name: string): Promise<'gone' | 'stuck'> {
  return Promise.race([
    new Promise<'gone' | 'stuck'>((resolve) => {
      const request = indexedDB.deleteDatabase(name)
      request.onsuccess = () => resolve('gone')
      request.onerror = () => resolve('stuck')
    }),
    new Promise<'stuck'>((resolve) => setTimeout(() => resolve('stuck'), 2000)),
  ])
}
describe('a store of the browser that another tab deletes', () => {
  test('lets it go at once and opens again for what is asked next', async () => {
    const held = heldDatabase('orden-pad', 1, (request) => request.result.createObjectStore('s'))
    const put = async (key: string) => {
      const tx = await held.transaction('s', 'readwrite')
      tx.objectStore('s').put(1, key)
      await new Promise((resolve) => (tx.oncomplete = resolve))
    }
    await put('a')
    expect(await deletedElsewhere('orden-pad')).toBe('gone')
    await put('b')
    const tx = await held.transaction('s')
    const keys = tx.objectStore('s').getAllKeys()
    await new Promise((resolve) => (keys.onsuccess = resolve))
    expect(keys.result).toEqual(['b'])
  })
})
describe('a change that fails halfway', () => {
  const half = (store: IDBObjectStore) => {
    store.delete('old')
    store.put(1, 'new')
    return store.put(() => undefined, 'refused')
  }
  test.each([
    ['at once', (held: Held) => within(held, 's', 'readwrite', (tx) => half(tx.objectStore('s')))],
    [
      'after a read',
      (held: Held) => held.landed('s', 'readwrite', (store) => answered(store.get('old')).then(() => half(store))),
    ],
  ])('%s leaves the store as it was and says why (lxorb/orden-issues#2662)', async (when, change) => {
    const held = heldDatabase(when === 'at once' ? 'orden-owed' : 'orden-pass', 1, (request) =>
      request.result.createObjectStore('s'),
    )
    await within(held, 's', 'readwrite', (tx) => tx.objectStore('s').put(1, 'old'))
    await expect(change(held)).rejects.toThrow('could not be cloned')
    expect(await within(held, 's', 'readonly', (tx) => tx.objectStore('s').getAllKeys())).toEqual(['old'])
  })
})
