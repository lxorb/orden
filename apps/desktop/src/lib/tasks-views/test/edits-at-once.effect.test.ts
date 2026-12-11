import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { addTask, todos } from '../../tasks-model/src/api'
import { patchTodo, TodoEditor } from '../src/api'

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
afterEach(async () => {
  close?.()
  close = undefined
  document.body.replaceChildren()
  await Promise.all(todos.todos.map((one) => todos.remove(one.id)))
})
async function opened(labels: string[], subtasks: string[]) {
  const made = await addTask(`Pack ${String(Math.random())}`, { typed: false })
  if (!made) throw new Error('no todo')
  const id = made.id
  await todos.update(id, {
    labels,
    subtasks: subtasks.map((title, at) => ({ id: `s${String(at)}`, title, done: false })),
  })
  const target = document.createElement('div')
  document.body.append(target)
  const view = mount(TodoEditor, {
    target,
    props: {
      get todo() {
        const now = todos.todo(id)
        if (!now) throw new Error('gone')
        return now
      },
      knownLabels: [],
      onchange: (patch) => patchTodo(id, patch),
      onremove: () => undefined,
      onclose: () => undefined,
    },
  })
  close = () => void unmount(view)
  flushSync()
  return { id, target }
}
describe('the todo editor writes one label or subtask at a time', () => {
  test('two subtasks ticked at once both stay ticked', async () => {
    const { id, target } = await opened([], ['bag', 'map', 'tent'])
    const boxes = [...target.querySelectorAll<HTMLInputElement>('input[type="checkbox"][aria-label="Done"]')]
    boxes[0]?.click()
    boxes[2]?.click()
    await vi.waitFor(() => expect(todos.todo(id)?.subtasks.map((one) => one.done)).toEqual([true, false, true]))
  })
  test('a label added while another is taken off keeps the one added', async () => {
    const { id, target } = await opened(['home'], [])
    const field = target.querySelector<HTMLInputElement>('[aria-label="Add label"]')
    if (!field) throw new Error('no field')
    field.value = 'work'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    target.querySelector<HTMLButtonElement>('[aria-label="Remove label home"]')?.click()
    await vi.waitFor(() => expect(todos.todo(id)?.labels).toEqual(['work']))
  })
  test('a subtask added and one taken off at once leaves the one added', async () => {
    const { id, target } = await opened([], ['bag'])
    const field = target.querySelector<HTMLInputElement>('[aria-label="Add subtask"]')
    if (!field) throw new Error('no field')
    field.value = 'map'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    target.querySelector<HTMLButtonElement>('[aria-label="Remove subtask"]')?.click()
    await vi.waitFor(() => expect(todos.todo(id)?.subtasks.map((one) => one.title)).toEqual(['map']))
  })
})
