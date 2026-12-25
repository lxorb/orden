import 'fake-indexeddb/auto'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { root, watch } from '../../../../test/effects/runes.svelte'
import { addDays } from '@orden/bases'
import { dayOf } from '../../platform/src/api'
import { BY_HAND, NO_LIST, type TodoChange, addTask, todos } from '../../tasks-model/src/api'
import { patchTodo, patchTodos, tickTodos } from '../src/acts'
import { shellWorld, Shown, TodosBoard, TodosPanel } from '../src/api'

const TOMORROW = addDays(dayOf(), 1)
let close: (() => void) | undefined
afterEach(async () => {
  close?.()
  close = undefined
  document.body.replaceChildren()
  await Promise.all(todos.todos.map((one) => todos.remove(one.id)))
})
async function made(patch: TodoChange = {}) {
  const one = await addTask('Oil the winch', { typed: false })
  if (!one) throw new Error('no todo')
  await todos.change(BY_HAND, one.id, patch)
  return one.id
}
test.each([
  ['panel', TodosPanel],
  ['board', TodosBoard],
])('a todo typed in the %s for a later day is seen there for a moment, and then goes', async (_, View) => {
  const target = document.createElement('div')
  document.body.append(target)
  const view = mount(View, { target })
  close = () => void unmount(view)
  flushSync()
  const field = target.querySelector<HTMLInputElement>('[data-todos-add]')
  if (!field) throw new Error('no field')
  field.value = 'Oil the winch tomorrow'
  field.setSelectionRange(field.value.length, field.value.length)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  field.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  const row = () => target.querySelector('[data-todo] .title')?.textContent
  await vi.waitFor(() => expect(row()).toBe('Oil the winch'), { timeout: 5000, interval: 10 })
  expect(todos.todos.map((one) => one.start)).toEqual([TOMORROW])
  await vi.waitFor(() => expect(row()).toBeUndefined(), 3000)
})
describe('a row that a change made here takes off the list', () => {
  const own = () => new Shown(shellWorld(() => todos.todos))
  test.each<[string, (shown: Shown, id: string) => Promise<unknown>]>([
    ['a later start in its details', (shown, id) => patchTodo(shown, id, { start: TOMORROW })],
    ['a later start from its menu', (shown, id) => patchTodos(shown, [id], { start: TOMORROW })],
    ['the label looked for taken off', (shown, id) => patchTodo(shown, id, { labels: ['sea'] })],
    [
      'a tick',
      (shown) =>
        tickTodos(
          shown,
          shown.todos.filter((one) => one.labels.includes('boat')),
          true,
        ),
    ],
  ])('stays a moment after %s, never gone in between, and leaves', async (_, act) => {
    const id = await made({ labels: ['boat'] })
    await todos.add(NO_LIST, { title: 'Paint the hull', labels: ['boat'], start: TOMORROW })
    await todos.add(NO_LIST, { title: 'Mend the sail', labels: ['boat'] })
    const shown = own()
    shown.setLabel('boat')
    const listed = () => shown.todos.some((one) => one.id === id)
    const seen: boolean[] = []
    const stop = root(() => watch(() => void seen.push(listed())))
    flushSync()
    await act(shown, id)
    flushSync()
    expect(new Set(seen)).toEqual(new Set([true]))
    await vi.waitFor(() => expect(listed()).toBe(false), 3000)
    stop()
  })
  test('is not brought back by a later change to a todo the list does not show', async () => {
    const id = await made({ start: TOMORROW })
    const shown = own()
    const acting = patchTodo(shown, id, { title: 'Oil both winches' })
    expect(shown.todos).toEqual([])
    await acting
    expect(shown.todos).toEqual([])
  })
})
