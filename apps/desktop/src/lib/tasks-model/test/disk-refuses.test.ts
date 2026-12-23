import { expect, test, vi } from 'vitest'
import { TodoStore } from '../src/api'
import { MemoryTodoDisk, MemoryTodoServer } from '../src/fake-server'

const on = (disk: MemoryTodoDisk) =>
  new TodoStore({
    openDisk: () => Promise.resolve(disk),
    now: () => Date.parse('2026-12-22T12:00:00'),
    channel: () => null,
    warn: () => undefined,
    later: () => () => undefined,
  })
test('a page of the account the disk refused is not passed over: it is asked for again and kept', async () => {
  const server = new MemoryTodoServer().forUser('u')
  const disk = new MemoryTodoDisk()
  const store = on(disk)
  await store.opened({ owner: 'u', server, device: 'laptop' })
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
  const first = on(disk)
  await first.opened({ owner: null, server: null, device: 'laptop' })
  await first.add({ title: 'Kept' })
  let refusals = 2
  const store = new TodoStore({
    openDisk: () => (refusals-- > 0 ? Promise.reject(new Error('disk full')) : Promise.resolve(disk)),
    now: () => Date.parse('2026-12-22T12:00:00'),
    channel: () => null,
    warn: () => undefined,
    later: () => () => undefined,
  })
  await store.opened({ owner: null, server: null, device: 'laptop' })
  expect((await store.add({ title: 'Too early' })).ok).toBe(false)
  await store.exchange()
  expect(store.todos.map((one) => one.title)).toEqual(['Kept'])
  expect((await store.add({ title: 'Now' })).ok).toBe(true)
})
test('what the disk took is told as kept, though the account changed hands before it answered', async () => {
  const disk = new MemoryTodoDisk()
  const others: string[] = []
  const store = new TodoStore({
    openDisk: (owner) => Promise.resolve(owner === null ? disk : new MemoryTodoDisk()),
    now: () => Date.parse('2026-12-22T12:00:00'),
    channel: (name) => {
      let closed = false
      return {
        onmessage: null,
        postMessage: () => {
          if (closed) throw new DOMException('the channel is closed', 'InvalidStateError')
          others.push(name)
        },
        close: () => (closed = true),
      }
    },
    warn: () => undefined,
    later: () => () => undefined,
  })
  await store.opened({ owner: null, server: null, device: 'laptop' })
  const put = disk.put.bind(disk)
  vi.spyOn(disk, 'put').mockImplementationOnce(async (items, cursor) => {
    const kept = await put(items, cursor)
    await store.opened({ owner: 'u', server: null, device: 'laptop' })
    return kept
  })
  expect((await store.add({ title: 'Kept' })).ok).toBe(true)
  expect([store.openedFor, store.todos.map((one) => one.title)]).toEqual(['u', ['Kept']])
  expect(others).toEqual(['orden-todos:u'])
})
test('what the disk refuses is refused to the caller and not shown as kept', async () => {
  const disk = new MemoryTodoDisk()
  const store = on(disk)
  await store.opened({ owner: null, server: null, device: 'laptop' })
  const kept = await store.add({ title: 'Kept' })
  if (!kept.ok) throw new Error(kept.error.message)
  const put = vi.spyOn(disk, 'put').mockRejectedValue(new Error('disk full'))
  expect((await store.add({ title: 'Lost' })).ok).toBe(false)
  expect((await store.update(kept.value.id, { title: 'Changed' })).ok).toBe(false)
  const both = [store.update(kept.value.id, { priority: 1 }), store.update(kept.value.id, { priority: 2 })]
  expect((await Promise.all(both)).map((one) => one.ok)).toEqual([false, false])
  expect((await store.remove(kept.value.id)).ok).toBe(false)
  expect(store.todos).toEqual([kept.value])
  put.mockRestore()
  expect((await store.update(kept.value.id, { title: 'Changed' })).ok).toBe(true)
  expect(store.todos.map((one) => one.title)).toEqual(['Changed'])
})
