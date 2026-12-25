import { ok } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { reactive } from '../../../../test/effects/runes.svelte'
import { dayOf } from '../../platform/src/api'
import { type Todo, todos } from '../../tasks-model/src/api'
import { todoOf } from '../../tasks-model/test/fakes'
import { shellWorld, Shown } from '../src/shown.svelte'

const TodoEditor = (await import('../src/TodoEditor.svelte')).default
const todo = (over: Partial<Todo>) =>
  todoOf({ id: 't1', title: 'Call Ann', description: 'about the trip', order: 1, created: 1, ...over })
let close: (() => void) | undefined
afterEach(() => {
  close?.()
  close = undefined
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
function editor(first: Todo) {
  const target = document.createElement('div')
  document.body.append(target)
  const onchange = vi.fn()
  vi.spyOn(todos, 'change').mockImplementation((_from, _id, patch) => {
    onchange(typeof patch === 'function' ? patch(first) : patch)
    return Promise.resolve(ok(first))
  })
  const props = reactive({ todo: first })
  const made = mount(TodoEditor, {
    target,
    props: {
      get todo() {
        return props.todo
      },
      shown: new Shown(shellWorld(() => [])),
      onclose: () => undefined,
    },
  })
  close = () => void unmount(made)
  flushSync()
  const field = (name: string) => {
    const found = target.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)
    if (!found) throw new Error(`no ${name}`)
    return found
  }
  return { props, onchange, field }
}
describe('the todo editor, while the todo changes elsewhere', () => {
  test('shows the new title and description and does not write the old ones back on blur', () => {
    const { props, onchange, field } = editor(todo({}))
    props.todo = todo({ title: 'Call Ann at noon', description: 'about the trip, and the car' })
    flushSync()
    expect(field('Title').value).toBe('Call Ann at noon')
    expect(field('Description').value).toBe('about the trip, and the car')
    for (const name of ['Title', 'Description']) {
      field(name).focus()
      field(name).blur()
    }
    flushSync()
    expect(onchange).not.toHaveBeenCalled()
  })
  test('keeps what is being typed when the todo changes elsewhere', () => {
    const { props, onchange, field } = editor(todo({}))
    const title = field('Title')
    title.focus()
    title.value = 'Call Ann today'
    title.dispatchEvent(new Event('input', { bubbles: true }))
    props.todo = todo({ title: 'Call Ann at noon', priority: 2 })
    flushSync()
    expect(title.value).toBe('Call Ann today')
    title.blur()
    flushSync()
    expect(onchange).toHaveBeenCalledWith({ title: 'Call Ann today' })
  })
  test('writes what is being typed when it goes while the caret is still in it', () => {
    const { onchange, field } = editor(todo({}))
    const title = field('Title')
    title.focus()
    title.value = 'Call Ann today'
    title.dispatchEvent(new Event('input', { bubbles: true }))
    close?.()
    close = undefined
    expect(onchange).toHaveBeenCalledWith({ title: 'Call Ann today' })
  })
  test('follows a change elsewhere after a blur that only trimmed what was typed', () => {
    const { props, onchange, field } = editor(todo({}))
    const title = field('Title')
    title.focus()
    title.value = 'Call Ann '
    title.dispatchEvent(new Event('input', { bubbles: true }))
    title.blur()
    flushSync()
    props.todo = todo({ title: 'Call Ann at noon' })
    flushSync()
    expect(title.value).toBe('Call Ann at noon')
    expect(onchange).not.toHaveBeenCalled()
  })
})
describe('the todo editor draws its fields with the app controls', () => {
  test('no field is a native dropdown or date input', () => {
    editor(todo({}))
    expect(
      document.querySelector('select, input[type="date"], input[type="time"], input[type="datetime-local"]'),
    ).toBeNull()
    expect(document.querySelectorAll('[role="combobox"]')).toHaveLength(2)
  })
  test('a start date typed into its field is written as a day', () => {
    const { onchange, field } = editor(todo({}))
    const start = field('Start date')
    start.focus()
    start.value = '2099-01-01'
    start.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(onchange).toHaveBeenCalledWith({ start: '2099-01-01' })
  })
  test('a day picked from the calendar is written as the deadline, and the picker stays open for a time', () => {
    const { onchange } = editor(todo({ deadline: '2099-01-10' }))
    document.querySelectorAll<HTMLButtonElement>('[aria-label="Choose a date"]')[1]?.click()
    flushSync()
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Deadline"]')
    expect(dialog).not.toBeNull()
    dialog?.querySelector<HTMLButtonElement>('[data-day="2099-01-12"]')?.click()
    flushSync()
    expect(onchange).toHaveBeenCalledWith({ deadline: '2099-01-12' })
    expect(document.querySelectorAll('[aria-label="Choose a date"]')[1]?.getAttribute('aria-expanded')).toBe('true')
  })
  test('a time beside the day is typed in the same field, and taken off there', () => {
    const { props, onchange, field } = editor(todo({ start: '2099-01-01' }))
    const typed = (words: string) => {
      field('Start date').value = words
      field('Start date').dispatchEvent(new Event('change', { bubbles: true }))
      flushSync()
    }
    typed('2099-01-01 13:00')
    expect(onchange).toHaveBeenLastCalledWith({ startTime: '13:00' })
    props.todo = todo({ start: '2099-01-01', startTime: '13:00' })
    flushSync()
    typed('2099-01-02')
    expect(onchange).toHaveBeenLastCalledWith({ start: '2099-01-02', startTime: null })
  })
  test('a time picked under the calendar of an undated todo is today, and the day picked next keeps it', () => {
    const { onchange } = editor(todo({}))
    document.querySelectorAll<HTMLButtonElement>('[aria-label="Choose a date"]')[1]?.click()
    flushSync()
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Deadline"]')
    const time = dialog?.querySelector<HTMLInputElement>('input[aria-label="Time"]')
    if (!time) throw new Error('no time')
    time.value = '1pm'
    time.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(onchange).toHaveBeenLastCalledWith({ deadline: dayOf(), deadlineTime: '13:00' })
    const other = dialog?.querySelector<HTMLButtonElement>('[data-day]:not([aria-current])')
    other?.click()
    flushSync()
    expect(onchange).toHaveBeenLastCalledWith({ deadline: other?.dataset.day, deadlineTime: '13:00' })
  })
  test('with no repeat the sheet shows no rule field and no switch, Custom shows the rule field, and Priority has no dot', () => {
    editor(todo({}))
    const sheet = () => document.querySelector('[data-todo-editor]')
    expect(sheet()?.querySelector('[data-todo-rule]')).toBeNull()
    expect(sheet()?.querySelector('[role="switch"]')).toBeNull()
    expect(sheet()?.querySelector('.tone')).toBeNull()
    sheet()?.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="Repeat"]')?.click()
    flushSync()
    ;[...document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((one) => one.textContent.trim() === 'Custom')
      ?.click()
    flushSync()
    const rule = sheet()?.querySelector<HTMLInputElement>('[data-todo-rule]')
    expect(rule?.placeholder).toBe('every 3 days, every month on the 1st')
    expect(rule?.closest('label')?.textContent).toContain('Rule')
  })
  test('a preset repeat shows the switch and no rule field, a rule of its own shows Custom with its words', () => {
    editor(todo({ repeat: 'every day' }))
    const sheet = () => document.querySelector('[data-todo-editor]')
    expect(sheet()?.querySelector('[data-todo-rule]')).toBeNull()
    expect(sheet()?.querySelector('[role="switch"]')).not.toBeNull()
    close?.()
    document.body.replaceChildren()
    editor(todo({ repeat: 'every 3 days' }))
    expect(sheet()?.querySelector('[role="combobox"][aria-label="Repeat"]')?.textContent).toContain('Custom')
    expect(sheet()?.querySelector<HTMLInputElement>('[data-todo-rule]')?.value).toBe('every 3 days')
  })
  test('the sheet offers no space for a todo', () => {
    editor(todo({}))
    expect(document.querySelector('[aria-label="Space"]')).toBeNull()
  })
})
describe('the start date of a todo', () => {
  const typed = (field: HTMLInputElement, words: string) => {
    field.value = words
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
  }
  const alert = () => document.querySelector('[role="alert"]')?.textContent
  test('a passed day typed is refused in words, until a later one is typed, and a passed deadline is taken', () => {
    const { onchange, field } = editor(todo({}))
    typed(field('Start date'), '2020-01-01')
    expect(onchange).not.toHaveBeenCalled()
    expect(alert()).toBe('Choose today or later')
    expect(field('Start date').getAttribute('aria-invalid')).toBe('true')
    typed(field('Start date'), `${dayOf()} 00:00`)
    expect(onchange).toHaveBeenLastCalledWith({ start: dayOf(), startTime: '00:00' })
    expect(alert()).toBeUndefined()
    typed(field('Deadline'), '2020-01-01')
    expect(onchange).toHaveBeenLastCalledWith({ deadline: '2020-01-01' })
  })
  test('one that has passed stays, and takes a time or is taken off', () => {
    const { onchange, field } = editor(todo({ start: '2020-01-01' }))
    const opener = document.querySelector<HTMLButtonElement>('[aria-label="Choose a date"]')
    opener?.click()
    flushSync()
    expect(document.activeElement?.getAttribute('data-day')).toBe('2020-01-01')
    document.querySelector<HTMLButtonElement>('[data-day="2020-01-02"]')?.click()
    document.querySelector<HTMLButtonElement>('[data-day="2020-01-01"]')?.click()
    flushSync()
    expect(opener?.getAttribute('aria-expanded')).toBe('true')
    expect(onchange).not.toHaveBeenCalled()
    typed(field('Start date'), '2020-01-01 13:00')
    expect(onchange).toHaveBeenLastCalledWith({ startTime: '13:00' })
    typed(field('Start date'), '')
    expect(onchange).toHaveBeenLastCalledWith({ start: null })
  })
  test('the words of a refusal do not move to the next todo', () => {
    const { props, field } = editor(todo({}))
    typed(field('Start date'), '2020-01-01')
    props.todo = todo({ id: 't2' })
    flushSync()
    expect(alert()).toBeUndefined()
  })
})
