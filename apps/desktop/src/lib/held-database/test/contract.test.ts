import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { existingDatabase, heldDatabase } from '../src/api'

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
test('a store of the browser that another tab deletes lets it go at once and opens again for what is asked next', async () => {
  const held = heldDatabase('orden-pad', 1, (request) => request.result.createObjectStore('s'))
  const put = (key: string) => held.within('s', 'readwrite', (store) => store.put(1, key))
  await put('a')
  expect(await deletedElsewhere('orden-pad')).toBe('gone')
  await put('b')
  expect(await held.within('s', 'readonly', (store) => store.getAllKeys())).toEqual(['b'])
})
test('a change that would wait for something else is refused before anything of it stays', async () => {
  const held = heldDatabase('orden-owed', 1, (request) => request.result.createObjectStore('s'))
  const waits = (store: IDBObjectStore) => {
    store.put(1, 'a')
    return Promise.resolve() as never
  }
  await expect(held.within('s', 'readwrite', waits)).rejects.toThrow('waits for nothing but its own requests')
  expect(await held.within('s', 'readonly', (store) => store.getAllKeys())).toEqual([])
})
test('a database that cannot be opened is never taken for one that is not there', async () => {
  expect(await existingDatabase('held-nowhere')).toBeNull()
  const opening = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
    throw new Error('the browser would not')
  })
  await expect(existingDatabase('held-nowhere')).rejects.toThrow('the browser would not')
  opening.mockRestore()
})
test('at its limit a change is told as taken back only when nothing of it stays, and one being kept is told as not known', async () => {
  const upgrade = (request: IDBOpenDBRequest) => request.result.createObjectStore('s')
  const [held, patient] = [heldDatabase('orden-scans', 1, upgrade, 250), heldDatabase('orden-scans', 1, upgrade)]
  const kept = () => patient.within('s', 'readonly', (store) => store.getAllKeys())
  expect(await kept()).toEqual([])
  const neverSaid = held.within('s', 'readwrite', function* (store) {
    yield store.put(1, 'kept')
    store.transaction.oncomplete = null
    store.transaction.commit()
  })
  await expect(neverSaid).rejects.toThrow('has not said yet whether it kept it')
  expect(await kept()).toEqual(['kept'])
  const silent = held.within('s', 'readwrite', function* (store) {
    yield store.put(1, 'silent')
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300)
    yield store.count()
  })
  await expect(silent).rejects.toThrow('did not answer and took it back')
  expect(await kept()).toEqual(['kept'])
})
