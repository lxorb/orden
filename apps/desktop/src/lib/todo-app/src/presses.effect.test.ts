import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { expect, test } from 'vitest'
import { addTask, tickTask, todos } from '../../tasks-model/src/api'
import { planOf, pressesOf } from './api'

providePort('sync.account', {
  token: null,
  user: null,
  spaces: [],
  signedIn: false,
  loadSpaces: async () => undefined,
  recheck: async () => undefined,
  signedOutBy: () => false,
  forgetWithSession: () => undefined,
  askBeforeLeaving: () => undefined,
})
test('Done pressed twice on the reminder of a repeating todo ticks the date it reminded of once', async () => {
  const made = await addTask('Pay rent', { typed: false })
  if (!made) throw new Error('no todo')
  await todos.update(made.id, { deadline: '2099-11-15', repeat: 'every month' })
  const plan = JSON.parse(planOf(todos.todos, Date.now(), 0)) as { reminders: { path: string; hash: string }[] }
  const reminder = plan.reminders.find((one) => one.path === made.id)
  expect(reminder?.hash).toBe('2099-11-15')
  const handedBack = JSON.stringify([{ act: 'done', path: made.id, hash: reminder?.hash }])
  for (const press of [...pressesOf(handedBack), ...pressesOf(handedBack)]) {
    await tickTask(press.id, true, press.hash || undefined)
  }
  expect(todos.todos.filter((one) => one.title === 'Pay rent' && one.done).map((one) => one.deadline)).toEqual([
    '2099-11-15',
  ])
  expect(todos.todo(made.id)?.deadline).toBe('2099-12-15')
})
