import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { addTask, listed, todos } from '../../tasks-model/src/api'
import { draw } from '../test/stage.svelte'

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
const TaskRows = (await import('./TaskRows.svelte')).default
test('every task with a place and words is a row, two at one place too, with a space or without (#2263)', () => {
  const tasks = [
    { at: 'Inbox.md#3', text: 'Call Ana' },
    { at: 'Inbox.md#3', text: 'Call Ana again', due: '2026-11-20' },
    { text: 'Nowhere' },
    { at: 'Inbox.md#4' },
  ]
  const { texts } = draw(TaskRows, { said: JSON.stringify({ total: tasks.length, tasks }) })
  expect(texts('.task .words')).toEqual(['Call Ana', 'Call Ana again'])
})
const older = (said: string) => said.replace(/,"occurrence":"[^"]*"/g, '')
const boxOf = (said: string, title: string) =>
  [...draw(TaskRows, { said }).target.querySelectorAll('.task')]
    .find((one) => one.textContent.includes(title))
    ?.querySelector<HTMLButtonElement>('[role="checkbox"]')
test('a repeating todo with a start and no deadline is ticked from a list kept from before lists named the date', async () => {
  const made = await addTask('Water plants', { typed: false })
  if (!made) throw new Error('no todo')
  await todos.update(made.id, { start: '2026-11-15', repeat: 'every month' })
  boxOf(older(JSON.stringify(await listed())), 'Water plants')?.click()
  await vi.waitFor(() => expect(todos.todo(made.id)?.start).not.toBe('2026-11-15'))
  const done = todos.todos.filter((one) => one.title === 'Water plants' && one.done)
  expect(done.map((one) => one.start)).toEqual(['2026-11-15'])
})
test.each([
  ['', 'Pay rent', (said: string) => said],
  [', also from a list kept from before lists named the date', 'Pay water', older],
])(
  'a repeating todo ticked from a list shown before it moved on to its next date is not ticked again%s',
  async (_, title, kept) => {
    const made = await addTask(title, { typed: false })
    if (!made) throw new Error('no todo')
    await todos.update(made.id, { deadline: '2099-11-15', repeat: 'every month' })
    const said = kept(JSON.stringify(await listed()))
    await todos.update(made.id, { done: true })
    const box = boxOf(said, title)
    box?.click()
    flushSync()
    expect(box?.getAttribute('aria-checked')).toBe('true')
    await vi.waitFor(() => {
      flushSync()
      expect(box?.getAttribute('aria-checked')).toBe('false')
    })
    const done = todos.todos.filter((one) => one.title === title && one.done)
    expect(done.map((one) => one.deadline)).toEqual(['2099-11-15'])
    expect(todos.todo(made.id)?.deadline).toBe('2099-12-15')
  },
)
