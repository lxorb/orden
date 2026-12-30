import { expect, test, vi } from 'vitest'
import { BY_HAND, NO_LIST } from '../src/api'
import { added, MemoryTodoDisk, MemoryTodoServer, storeOn } from './fakes'

test('a page of the account the disk refused is not passed over: it is asked for again and kept', async () => {
  const server = new MemoryTodoServer().forUser('u')
  const disk = new MemoryTodoDisk()
  const store = storeOn(disk)
  await store.opened({ owner: 'u', server })
  await store.exchange()
  const stamp = '000000001-0000-x'
  const phone = { kind: 'todo', title: 'From the phone' }
  await server.push([{ id: 'a', fields: phone, stamps: { kind: stamp, title: stamp } }])
  const put = vi.spyOn(disk, 'put').mockRejectedValue(new Error('disk full'))
  expect(await store.exchange()).toBe(false)
  put.mockRestore()
  expect(await store.exchange()).toBe(true)
  expect((await disk.items()).map((one) => one.fields.title)).toEqual(['From the phone'])
})
test('todos the disk would not open once are opened by the next look or the next change, not only by a restart', async () => {
  const disk = new MemoryTodoDisk()
  const first = storeOn(disk)
  await first.opened({ owner: null, server: null })
  await first.add(NO_LIST, { title: 'Kept' })
  let refusals = 2
  const store = storeOn(disk, {
    openDisk: () => (refusals-- > 0 ? Promise.reject(new Error('disk full')) : Promise.resolve(disk)),
  })
  await store.opened({ owner: null, server: null })
  expect((await store.add(NO_LIST, { title: 'Too early' })).ok).toBe(false)
  await store.exchange()
  expect(store.todos.map((one) => one.title)).toEqual(['Kept'])
  expect((await store.add(NO_LIST, { title: 'Now' })).ok).toBe(true)
})
test('the todos of one account are gone from view when those of the next do not open', async () => {
  const openDisk = (owner: string | null) =>
    owner === 'bob' ? Promise.reject(new Error('disk full')) : Promise.resolve(new MemoryTodoDisk())
  const store = storeOn(new MemoryTodoDisk(), { openDisk })
  await store.opened({ owner: 'alice', server: null })
  await added(store, { title: 'Of Alice' })
  await store.opened({ owner: 'bob', server: null })
  expect([store.openedFor, store.todos]).toEqual([undefined, []])
})
test('what the disk took is told as kept, though the account changed hands before it answered', async () => {
  const disk = new MemoryTodoDisk()
  const store = storeOn(disk, { openDisk: (owner) => Promise.resolve(owner === null ? disk : new MemoryTodoDisk()) })
  await store.opened({ owner: null, server: null })
  const put = disk.put.bind(disk)
  vi.spyOn(disk, 'put').mockImplementationOnce(async (...sent) => {
    const kept = await put(...sent)
    await store.opened({ owner: 'u', server: null })
    return kept
  })
  expect((await store.add(NO_LIST, { title: 'Kept' })).ok).toBe(true)
  expect([store.openedFor, store.todos.map((one) => one.title)]).toEqual(['u', ['Kept']])
})
test('what the disk refuses is refused to the caller and not shown as kept', async () => {
  const disk = new MemoryTodoDisk()
  const store = storeOn(disk)
  await store.opened({ owner: null, server: null })
  const kept = await added(store, { title: 'Kept' })
  const put = vi.spyOn(disk, 'put').mockRejectedValue(new Error('disk full'))
  expect((await store.add(NO_LIST, { title: 'Lost' })).ok).toBe(false)
  expect((await store.change(BY_HAND, kept.id, { title: 'Changed' })).ok).toBe(false)
  const both = [store.change(BY_HAND, kept.id, { priority: 1 }), store.change(BY_HAND, kept.id, { priority: 2 })]
  expect((await Promise.all(both)).map((one) => one.ok)).toEqual([false, false])
  expect((await store.remove(kept.id)).ok).toBe(false)
  expect(store.todos).toEqual([kept])
  put.mockRestore()
  expect((await store.change(BY_HAND, kept.id, { title: 'Changed' })).ok).toBe(true)
  expect(store.todos.map((one) => one.title)).toEqual(['Changed'])
})
