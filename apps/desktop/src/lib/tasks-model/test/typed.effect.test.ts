import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { expect, test } from 'vitest'
import { addTask, dayAfter, dayOf, todos } from '../src/api'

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
test('a todo added by text starts at the time beside its day, and keeps a time alone in its title', async () => {
  const added = await addTask('call at 4pm tomorrow')
  const made = todos.todos.find((one) => one.id === added?.id)
  expect(made).toMatchObject({ title: 'call', start: dayAfter(dayOf(), 1), startTime: '16:00' })
  const alone = await addTask('call at 4pm')
  expect(todos.todos.find((one) => one.id === alone?.id)).toMatchObject({ title: 'call at 4pm', start: null })
})
test('a todo added by text that says how it repeats keeps that rule and leaves it out of its title', async () => {
  const added = await addTask('Pay rent every month on the 1st')
  const made = todos.todos.find((one) => one.id === added?.id)
  expect(made).toMatchObject({ title: 'Pay rent', repeat: 'every month on the 1st' })
})
