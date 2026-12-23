import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { addDays } from '@orden/bases'
import { dayOf } from '../../platform/src/api'
import { addTask, todos } from '../src/api'

test('a todo added by text starts at the time beside its day, and keeps a time alone in its title', async () => {
  const added = await addTask('call at 4pm tomorrow')
  const made = todos.todos.find((one) => one.id === added?.id)
  expect(made).toMatchObject({ title: 'call', start: addDays(dayOf(), 1), startTime: '16:00' })
  const alone = await addTask('call at 4pm')
  expect(todos.todos.find((one) => one.id === alone?.id)).toMatchObject({ title: 'call at 4pm', start: null })
})
test('a todo added by text that says how it repeats keeps that rule and leaves it out of its title', async () => {
  const added = await addTask('Pay rent every month on the 1st')
  const made = todos.todos.find((one) => one.id === added?.id)
  expect(made).toMatchObject({ title: 'Pay rent', repeat: 'every month on the 1st' })
})
