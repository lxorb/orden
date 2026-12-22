import { expect, test, vi } from 'vitest'
import { MemoryTodoDisk, TodoStore } from '../src/api'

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
