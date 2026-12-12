import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { addTask, listed, todos } from '../../tasks-model/src/api'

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
function rows(tasks: unknown[]): string[] {
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(TaskRows, { target, props: { said: JSON.stringify({ total: tasks.length, tasks }) } })
  flushSync()
  const out = [...target.querySelectorAll('.task .words')].map((one) => one.textContent)
  void unmount(shown)
  target.remove()
  return out
}
test('a task with no space is a row of its own (#2263)', () => {
  expect(
    rows([
      { at: 'Inbox.md#3', text: 'Call Ana' },
      { at: 'Garden.md#1', text: 'Water the roses', due: '2026-11-20' },
    ]),
  ).toEqual(['Call Ana', 'Water the roses'])
})
test('two tasks at one place are two rows, and a row without its place or words is left out', () => {
  expect(
    rows([
      { at: 'Inbox.md#3', text: 'Call Ana' },
      { at: 'Inbox.md#3', text: 'Call Ana again' },
      { text: 'Nowhere' },
      { at: 'Inbox.md#4' },
    ]),
  ).toEqual(['Call Ana', 'Call Ana again'])
})
test.each([
  ['', 'Pay rent', (said: string) => said],
  [
    ', also from a list kept from before lists named the date',
    'Pay water',
    (said: string) => said.replace(/,"occurrence":"[^"]*"/g, ''),
  ],
])(
  'a repeating todo ticked from a list shown before it moved on to its next date is not ticked again%s',
  async (_, title, kept) => {
    const made = await addTask(title, { typed: false })
    if (!made) throw new Error('no todo')
    await todos.update(made.id, { deadline: '2099-11-15', repeat: 'every month' })
    const said = kept(JSON.stringify(await listed()))
    await todos.update(made.id, { done: true })
    const target = document.createElement('div')
    document.body.append(target)
    const shown = mount(TaskRows, { target, props: { said } })
    flushSync()
    const box = [...target.querySelectorAll<HTMLElement>('.task')]
      .find((one) => one.textContent.includes(title))
      ?.querySelector<HTMLButtonElement>('[role="checkbox"]')
    if (!box) throw new Error('no row')
    box.click()
    flushSync()
    expect(box.getAttribute('aria-checked')).toBe('true')
    await vi.waitFor(() => {
      flushSync()
      expect(box.getAttribute('aria-checked')).toBe('false')
    })
    void unmount(shown)
    target.remove()
    expect(todos.todos.filter((one) => one.title === title && one.done).map((one) => one.deadline)).toEqual([
      '2099-11-15',
    ])
    expect(todos.todo(made.id)?.deadline).toBe('2099-12-15')
  },
)
