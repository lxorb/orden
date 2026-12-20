import 'fake-indexeddb/auto'
import { providePort, registerCommand } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { addTask, todos } from '../../tasks-model/src/api'
import { TodosPanel } from '../src/api'
import { idle } from '../../../../test/effects/settle'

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
let close: (() => void) | undefined
afterEach(() => {
  close?.()
  close = undefined
  document.body.replaceChildren()
})
test('the panel opens the whole Todos tab from an Open chip before Show done', async () => {
  const ran: string[] = []
  const unregister = registerCommand('views.todos', () => Promise.resolve(() => void ran.push('todos')))
  const target = document.createElement('div')
  document.body.append(target)
  const view = mount(TodosPanel, { target })
  close = () => void unmount(view)
  flushSync()
  const chips = [...target.querySelectorAll<HTMLButtonElement>('.bar button.orden-chip')].map((one) =>
    one.textContent.trim(),
  )
  expect(chips.slice(0, 2)).toEqual(['Open', 'Show done'])
  target.querySelector<HTMLButtonElement>('[data-todos-open]')?.click()
  await new Promise((done) => setTimeout(done, 0))
  expect(ran).toEqual(['todos'])
  unregister()
})
test('a todo opened in the panel is one block that draws its title once, in the field that edits it', async () => {
  const made = async (title: string) => {
    const one = await addTask(`${title} ${String(Math.random())}`, { typed: false })
    if (!one) throw new Error('no todo')
    return one
  }
  const socks = await made('Warm socks')
  const next = await made('Call the bank')
  const target = document.createElement('div')
  document.body.append(target)
  const view = mount(TodosPanel, { target })
  close = () => void unmount(view)
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector(`[data-todo="${next.id}"]`)).not.toBeNull()
  })
  target.querySelector<HTMLButtonElement>(`[data-todo="${socks.id}"] button.body`)?.click()
  flushSync()
  await idle(0)
  const block = target.querySelector<HTMLElement>(`[data-todo-editor="${socks.id}"]`)
  if (!block) throw new Error('no open todo')
  const named = todos.todo(socks.id)?.title
  const drawn = [
    ...[...target.querySelectorAll('*')].filter((one) => one.childElementCount === 0 && one.textContent === named),
    ...[...target.querySelectorAll('input')].filter((one) => one.value === named),
  ]
  expect(drawn).toEqual([block.querySelector('input[aria-label="Title"]')])
  expect(block.querySelector('input[type="checkbox"][aria-label="Done"]')).not.toBeNull()
  expect(block.querySelector('textarea[aria-label="Description"]')).not.toBeNull()
  expect(block.contains(document.activeElement)).toBe(true)
  const title = block.querySelector<HTMLInputElement>('input[aria-label="Title"]')
  if (!title) throw new Error('no title field')
  title.value = 'Warm wool socks'
  title.dispatchEvent(new Event('input', { bubbles: true }))
  title.dispatchEvent(new FocusEvent('blur'))
  await vi.waitFor(() => expect(todos.todo(socks.id)?.title).toBe('Warm wool socks'))
  block.querySelector<HTMLInputElement>('input[aria-label="Done"]')?.click()
  await vi.waitFor(() => expect(todos.todo(socks.id)?.done).toBe(true))
  await Promise.all([socks, next].map((one) => todos.remove(one.id)))
})
