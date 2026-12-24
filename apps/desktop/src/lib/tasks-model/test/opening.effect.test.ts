import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { addTask, listed, NO_LIST, todos } from '../src/api'

test('a task added before anything opened the todos still lands, and can be listed and ticked', async () => {
  const made = await addTask('Water the plants', { typed: false })
  if (!made) throw new Error('no task')
  expect((await listed()).tasks.map((one) => one.text)).toEqual(['Water the plants'])
  expect((await todos.change(NO_LIST, made.id, { done: true })).ok).toBe(true)
  expect((await listed()).tasks).toEqual([])
})
