import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'

const { todos } = await import('../../tasks-model/src/api')
await todos.opened({ owner: null, server: null })
const { addTask } = await import('./write')
test('the start date picked in quick add is the todo’s start, and its deadline stays its own', async () => {
  const rent = await addTask({ title: 'Pay rent', labels: [], start: '2026-11-20' })
  const taxes = await addTask({ title: 'File taxes', labels: [], start: '2026-11-20', deadline: '2026-11-30' })
  expect([rent, taxes].map((one) => [one?.title, one?.start, one?.deadline])).toEqual([
    ['Pay rent', '2026-11-20', null],
    ['File taxes', '2026-11-20', '2026-11-30'],
  ])
})
test('a task sent again under its id is the todo it already is', async () => {
  const milk = { title: 'Buy milk', labels: [] }
  const first = await addTask(milk, { id: 'sent-1' })
  expect(first?.id).toBe('sent-1')
  await todos.change('by hand', 'sent-1', { done: true })
  expect((await addTask(milk, { id: 'sent-1' }))?.done).toBe(true)
  expect(todos.todos.filter((one) => one.title === 'Buy milk')).toHaveLength(1)
})
test('the times picked or typed in quick add are kept on their days', async () => {
  const fields = { labels: [], start: '2026-11-20', startTime: '09:30', deadline: '2026-11-30', deadlineTime: '13:00' }
  expect(await addTask({ title: 'File taxes', ...fields })).toMatchObject({
    startTime: '09:30',
    deadlineTime: '13:00',
  })
})
