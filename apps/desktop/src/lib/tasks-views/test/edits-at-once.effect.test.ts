import 'fake-indexeddb/auto'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { addTask, BY_HAND, todos } from '../../tasks-model/src/api'
import { shellWorld, Shown, TodoEditor, TodosPanel } from '../src/api'

let close: (() => void) | undefined
const askedOnceGone = vi.fn()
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
  await todos.change(BY_HAND, id, {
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
        if (!now) {
          askedOnceGone()
          throw new Error('gone')
        }
        return now
      },
      shown: new Shown(shellWorld(() => [])),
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
  test('a todo that goes while its change is on its way is not asked for again (lxorb/orden-issues#3111)', async () => {
    const { id, target } = await opened(['home'], [])
    let answer = (): void => undefined
    const answered = new Promise<void>((done) => (answer = done))
    const change = todos.change.bind(todos)
    const held = vi.spyOn(todos, 'change').mockImplementation(async (...asked) => {
      const said = await change(...asked)
      await answered
      return said
    })
    target.querySelector<HTMLButtonElement>('[aria-label="Remove label home"]')?.click()
    await vi.waitFor(() => expect(todos.todo(id)?.labels).toEqual([]))
    close?.()
    close = undefined
    await todos.remove(id)
    answer()
    await settle()
    held.mockRestore()
    expect(askedOnceGone).not.toHaveBeenCalled()
  })
})
describe('what is typed into the todo editor', () => {
  const typing = (target: HTMLElement, name: string) => {
    const field = target.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)
    if (!field) throw new Error(`no ${name}`)
    field.focus()
    return {
      field,
      type: (words: string) => {
        field.value = words
        field.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
      },
    }
  }
  test('is in the store letter by letter, before the field is left (lxorb/orden-issues#3029)', async () => {
    const { id, target } = await opened([], ['bag'])
    const title = typing(target, 'Title')
    for (const words of ['T', 'Te', 'Ten', 'Te', 'Ten', 'Tent ']) title.type(words)
    expect(title.field.value).toBe('Tent ')
    typing(target, 'Description').type('two\npoles ')
    const subtask = typing(target, 'Add subtask')
    for (const words of ['m', 'ma', 'map']) subtask.type(words)
    await vi.waitFor(() => {
      const now = todos.todo(id)
      expect([now?.title, now?.description]).toEqual(['Tent', 'two\npoles '])
      expect(now?.subtasks.map((one) => one.title)).toEqual(['bag', 'map'])
    })
    flushSync()
    expect([title.field.value, subtask.field.value]).toEqual(['Tent', 'map'])
    expect([...target.querySelectorAll('.words')].map((one) => one.textContent)).toEqual(['bag'])
    subtask.field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(subtask.field.value).toBe('')
    expect([...target.querySelectorAll('.words')].map((one) => one.textContent)).toEqual(['bag', 'map'])
  })
  test('gives back the title it had when the field is left empty', async () => {
    const { id, target } = await opened([], [])
    const was = todos.todo(id)?.title
    const { field, type } = typing(target, 'Title')
    type('P')
    await vi.waitFor(() => expect(todos.todo(id)?.title).toBe('P'))
    type('')
    field.blur()
    await vi.waitFor(() => expect(todos.todo(id)?.title).toBe(was))
    flushSync()
    expect(field.value).toBe(was)
  })
  test('a letter typed and taken back leaves what another device wrote meanwhile', async () => {
    const { id, target } = await opened([], [])
    const { field, type } = typing(target, 'Title')
    const was = field.value
    type(`${was}s`)
    await vi.waitFor(() => expect(todos.todo(id)?.title).toBe(`${was}s`))
    type(was)
    await vi.waitFor(() => expect(todos.todo(id)?.title).toBe(was))
    await todos.change(BY_HAND, id, { title: 'Pack the tent' })
    field.blur()
    await settle()
    expect(todos.todo(id)?.title).toBe('Pack the tent')
  })
  test('words another device wrote while a description is typed are kept beside it, and the field stays as typed until it is left', async () => {
    const { id, target } = await opened([], [])
    const { field, type } = typing(target, 'Description')
    type('Pack')
    await vi.waitFor(() => expect(todos.todo(id)?.description).toBe('Pack'))
    await todos.change(BY_HAND, id, { description: 'Pack\nand a map' })
    flushSync()
    expect(field.value).toBe('Pack')
    type('Pack the tent')
    await vi.waitFor(() => expect(todos.todo(id)?.description).toBe('Pack the tent\nand a map'))
    flushSync()
    expect(field.value).toBe('Pack the tent')
    field.blur()
    await settle()
    flushSync()
    expect([field.value, todos.todo(id)?.description]).toEqual(Array(2).fill('Pack the tent\nand a map'))
  })
  test('a subtask refused after Enter is back in its field', async () => {
    const { id, target } = await opened([], [])
    const { field, type } = typing(target, 'Add subtask')
    const change = vi.spyOn(todos, 'change').mockResolvedValue({ ok: false, error: new Error('no room') } as never)
    type('map')
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.waitFor(() => expect(target.textContent).toContain('no room'))
    flushSync()
    expect(field.value).toBe('map')
    expect(todos.todo(id)?.subtasks).toEqual([])
    change.mockRestore()
    field.blur()
    await vi.waitFor(() => expect(todos.todo(id)?.subtasks.map((one) => one.title)).toEqual(['map']))
  })
  test('keeps the caret in a list ordered by title, until the todo is closed', async () => {
    localStorage.setItem('orden:todos-shown', JSON.stringify({ sort: 'title' }))
    const names = ['apples', 'bread', 'cheese']
    for (const name of names) await addTask(name, { typed: false })
    const target = document.body.appendChild(document.createElement('div'))
    const view = mount(TodosPanel, { target })
    close = () => {
      void unmount(view)
      localStorage.clear()
    }
    flushSync()
    const order = () =>
      [...target.querySelectorAll<HTMLElement>('[data-todo]')].map((one) => todos.todo(one.dataset.todo ?? '')?.title)
    expect(order()).toEqual(names)
    target.querySelector<HTMLButtonElement>('[data-todo] button.body')?.click()
    flushSync()
    const { field, type } = typing(target, 'Title')
    for (const words of ['z', 'zo', 'zoo']) {
      type(words)
      await vi.waitFor(() => expect(order()).toEqual([words, 'bread', 'cheese']))
      flushSync()
      expect(document.activeElement).toBe(field)
    }
    typing(target, 'Description')
    await settle()
    flushSync()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Description')
    target.querySelector<HTMLButtonElement>('[aria-label="Close"]')?.click()
    await vi.waitFor(() => expect(order()).toEqual(['bread', 'cheese', 'zoo']))
  })
})
