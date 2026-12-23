import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import '../../sync-base-ports'
import { addTask, listed, tickTask } from '../src/api'

test('a task added before anything opened the todos still lands, and can be listed and ticked', async () => {
  const made = await addTask('Water the plants', { typed: false })
  if (!made) throw new Error('no task')
  expect((await listed()).tasks.map((one) => one.text)).toEqual(['Water the plants'])
  expect(await tickTask(made.id, true)).toBe(true)
  expect((await listed()).tasks).toEqual([])
})
