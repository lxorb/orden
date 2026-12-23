import { expect, test, vi } from 'vitest'
import { MemoryTodoDisk, MemoryTodoServer, TodoStore } from '../src/api'
import { joined, type Kept, TodoRecords } from '../src/records'

test('two copies of a todo join to the same one whichever comes first, and a field the account has is never sent again', () => {
  const copies: Kept[] = [
    { id: 'a', fields: {}, stamps: {}, dirty: [] },
    ...['1', '2'].flatMap((at) =>
      [[], ['title']].map((dirty): Kept => ({ id: 'a', fields: { title: at }, stamps: { title: at }, dirty })),
    ),
  ]
  for (const one of copies) {
    expect(joined(one, one)).toEqual(one)
    for (const two of copies) {
      expect(joined(one, two)).toEqual(joined(two, one))
      for (const three of copies) expect(joined(joined(one, two), three)).toEqual(joined(one, joined(two, three)))
    }
  }
})
test('a page of the account the disk refused is not passed over: it is asked for again and kept', async () => {
  const server = new MemoryTodoServer().forUser('u')
  const stamp = '000000001-0000-x'
  await server.push([{ id: 'a', fields: { title: 'From the phone' }, stamps: { title: stamp } }])
  const disk = new MemoryTodoDisk()
  const records = new TodoRecords(disk, 'laptop', () => 1)
  const put = vi.spyOn(disk, 'put').mockRejectedValue(new Error('disk full'))
  await expect(records.exchange(server)).rejects.toThrow('disk full')
  put.mockRestore()
  await records.exchange(server)
  expect((await disk.items()).map((one) => one.fields.title)).toEqual(['From the phone'])
})
test('what the disk refuses is refused to the caller and not shown as kept', async () => {
  const disk = new MemoryTodoDisk()
  const store = new TodoStore({
    openDisk: () => Promise.resolve(disk),
    now: () => Date.parse('2026-12-22T12:00:00'),
    channel: () => null,
    warn: () => undefined,
    later: () => () => undefined,
  })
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
