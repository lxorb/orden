import 'fake-indexeddb/auto'
import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { BY_HAND, addTask, listed, todos } from '../../tasks-model/src/api'
import { draw } from '../test/stage.svelte'
import TaskRows from './TaskRows.svelte'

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
  await todos.change(BY_HAND, made.id, { start: '2026-01-15', repeat: 'every month' })
  boxOf(older(JSON.stringify(await listed())), 'Water plants')?.click()
  await vi.waitFor(() => expect(todos.todo(made.id)?.start).not.toBe('2026-01-15'))
  const done = todos.todos.filter((one) => one.title === 'Water plants' && one.done)
  expect(done.map((one) => one.start)).toEqual(['2026-01-15'])
})
const checked = (box: Element | null | undefined) => {
  flushSync()
  return box?.getAttribute('aria-checked')
}
test('a todo ticked in the list is ticked when the list is drawn again, and unticked where it was unticked elsewhere (lxorb/orden-issues#3356)', async () => {
  const made = await addTask('Call Ana', { typed: false })
  if (!made) throw new Error('no todo')
  const said = JSON.stringify(await listed())
  const first = boxOf(said, 'Call Ana')
  first?.click()
  await vi.waitFor(() => expect(checked(first)).toBe('true'))
  const again = boxOf(said, 'Call Ana')
  expect(checked(again)).toBe('true')
  await todos.change(BY_HAND, made.id, { done: false })
  expect(checked(again)).toBe('false')
})
test.each([
  ['', 'Pay rent', (said: string) => said],
  [', also from a list kept from before lists named the date', 'Pay water', older],
])(
  'a list from before a repeating todo moved on shows and changes its own date, and no other%s',
  async (_, title, kept) => {
    const made = await addTask(title, { typed: false })
    if (!made) throw new Error('no todo')
    await todos.change(BY_HAND, made.id, { deadline: '2099-11-15', repeat: 'every month' })
    const [first, next] = [
      kept(JSON.stringify(await listed())),
      await todos.change(BY_HAND, made.id, { done: true }).then(async () => kept(JSON.stringify(await listed()))),
    ]
    const [before, after] = [boxOf(first, title), boxOf(next, title)]
    await vi.waitFor(() => expect([checked(before), checked(after)]).toEqual(['true', 'false']))
    for (const gone of [true, false]) {
      before?.click()
      await vi.waitFor(() => expect(checked(before)).toBe(String(!gone)))
      expect([before?.disabled, after?.disabled]).toEqual([false, gone])
    }
    after?.click()
    await vi.waitFor(() => expect(checked(after)).toBe('true'))
    before?.click()
    await vi.waitFor(() => expect([checked(before), checked(after)]).toEqual(['false', 'true']))
    expect(todos.todo(made.id)?.deadline).toBe('2100-01-15')
    before?.click()
    await vi.waitFor(() => expect(checked(before)).toBe('true'))
    after?.click()
    await vi.waitFor(() => expect(checked(after)).toBe('false'))
    expect(todos.todo(made.id)?.deadline).toBe('2099-12-15')
  },
)
test('a list from before the last date of a repeating todo opens its own date again, not the last one', async () => {
  const made = await addTask('Pay fee', { typed: false })
  if (!made) throw new Error('no todo')
  await todos.change(BY_HAND, made.id, { deadline: '2099-11-15', repeat: 'every month until 2099-12-20' })
  const box = boxOf(JSON.stringify(await listed()), 'Pay fee')
  for (const done of [true, true]) await todos.change(BY_HAND, made.id, { done })
  await vi.waitFor(() => expect(checked(box)).toBe('true'))
  box?.click()
  await vi.waitFor(() => expect(checked(box)).toBe('false'))
  const now = todos.todos.filter((one) => one.title === 'Pay fee').map((one) => [one.deadline, one.done])
  expect(now.sort()).toEqual([
    ['2099-11-15', false],
    ['2099-12-15', true],
  ])
})
