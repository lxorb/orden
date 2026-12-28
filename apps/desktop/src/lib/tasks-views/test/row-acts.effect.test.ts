import 'fake-indexeddb/auto'
import { err, failure, providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { BY_HAND, addTask, todos } from '../../tasks-model/src/api'
import { menu, prompt } from '../../ui-kit/src/api'
import { shellWorld, Shown, TodosBoard, TodosPanel } from '../src/api'
import { swiped } from '../src/swipe'
import { undoToast } from '../../undo-toast/src/api'
import { idle } from '../../../../test/effects/settle'
import { shortcuts } from '../../shortcuts/src/api'

providePort('keys', {
  pressed: (id, event) => shortcuts.pressed(id, event),
  hint: (id) => shortcuts.hint(id),
})
let close: (() => void) | undefined
afterEach(() => {
  close?.()
  close = undefined
  menu.hide()
  document.body.replaceChildren()
})
async function made(title: string) {
  const one = await addTask(`${title} ${String(Math.random())}`, { typed: false })
  if (!one) throw new Error('no todo')
  return one
}
function shown(View: typeof TodosPanel) {
  const target = document.createElement('div')
  document.body.append(target)
  const view = mount(View, { target })
  close = () => void unmount(view)
  flushSync()
  const row = (id: string) => target.querySelector<HTMLElement>(`[data-todo="${id}"]`)
  const body = (id: string) => row(id)?.querySelector<HTMLButtonElement>('button.body') ?? null
  return { target, row, body }
}
const gone = async (...ids: string[]) =>
  vi.waitFor(() => {
    for (const id of ids) expect(todos.todo(id)).toBeNull()
  })
const VIEWS = [
  ['panel', TodosPanel],
  ['board', TodosBoard],
] as const
describe.each(VIEWS)('a todo row in the %s', (_, View) => {
  test('marked done from a menu opened before the todo moved on to its next date does nothing, says so, and offers no undo', async () => {
    const one = await made('Pay rent')
    const id = one.id
    await todos.change(BY_HAND, id, { deadline: '2099-11-15', repeat: 'every month' })
    const title = todos.todo(id)?.title
    const { row } = shown(View)
    row(id)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    const mark = menu.items.find((item) => item !== null && item.label === 'Mark as done')
    if (!mark) throw new Error('no Mark as done in the row menu')
    await todos.change(BY_HAND, id, { done: true })
    undoToast.dismiss()
    const said = vi.fn<(words: string) => void>()
    const taken = providePort('shell.notice', { say: said })
    mark.run()
    await vi.waitFor(() => expect(said).toHaveBeenCalledWith(expect.stringContaining('the todo is on 2099-12-15 now')))
    taken()
    expect(todos.todo(id)?.deadline).toBe('2099-12-15')
    expect(todos.todos.filter((todo) => todo.title === title && todo.done)).toHaveLength(1)
    expect(undoToast.own).toBeNull()
    for (const one of todos.todos.filter((todo) => todo.title === title)) await todos.remove(one.id)
  })
  test('says so when what its menu was asked to change was not kept, and offers no undo of it', async () => {
    const one = await made('Water the plants')
    const { row } = shown(View)
    row(one.id)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    const said = vi.fn<(words: string) => void>()
    const taken = providePort('shell.notice', { say: said })
    const lost = err(failure('tasks-model', 'failed', 'the todo was not kept'))
    const update = vi.spyOn(todos, 'change').mockResolvedValue(lost)
    undoToast.dismiss()
    const priorities = await menu.items.find((item) => item?.label === 'Priority')?.more?.()
    for (const label of ['Mark as done', 'High']) {
      ;[...menu.items, ...(priorities ?? [])].find((item) => item?.label === label)?.run()
      await vi.waitFor(() => expect(said).toHaveBeenLastCalledWith('the todo was not kept'))
      said.mockClear()
    }
    expect(undoToast.own).toBeNull()
    update.mockRestore()
    taken()
    await todos.remove(one.id)
  })
  test('opens a row menu whose Delete deletes it', async () => {
    const one = await made('Water the plants')
    const { row } = shown(View)
    row(one.id)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    expect(menu.open).toBe(true)
    const remove = menu.items.find((item) => item !== null && item.label === 'Delete')
    if (!remove) throw new Error('no Delete in the row menu')
    expect(remove.danger).toBe(true)
    remove.run()
    await gone(one.id)
  })
  test('is deleted by the Delete key', async () => {
    const one = await made('Call the bank')
    const { body } = shown(View)
    body(one.id)?.focus()
    body(one.id)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
    await gone(one.id)
  })
  test('is picked with another by an alt click, and the picked ones go together once asked', async () => {
    const first = await made('Read a book')
    const second = await made('Plan the trip')
    const { body, row } = shown(View)
    body(first.id)?.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true }))
    flushSync()
    body(second.id)?.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true }))
    flushSync()
    expect(row(first.id)?.classList.contains('is-picked')).toBe(true)
    expect(row(second.id)?.classList.contains('is-picked')).toBe(true)
    expect(document.querySelector('[data-todo-editor]')).toBeNull()
    body(second.id)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(prompt.mode).toBe('confirm'))
    expect(todos.todo(first.id)).not.toBeNull()
    prompt.submit()
    await gone(first.id, second.id)
  })
  test('is deleted by a swipe to the left on a touch screen', async () => {
    const one = await made('Take out the bins')
    const finger = fingerOn(shown(View).row(one.id))
    finger('pointerdown', 250)
    finger('pointermove', 200)
    finger('pointermove', 100)
    finger('pointerup', 60)
    await gone(one.id)
  })
  test('is marked done by a swipe to the right from its checkbox, ticked before it settles', async () => {
    const one = await made('Call the bank')
    const { row } = shown(View)
    const finger = fingerOn(row(one.id), 'input.tick')
    finger('pointerdown', 40)
    finger('pointermove', 80)
    finger('pointermove', 170)
    const swipe = row(one.id)?.closest<HTMLElement>('.swipe')
    expect(swipe?.dataset.swipe).toBe('done')
    expect(swipe?.hasAttribute('data-armed')).toBe(true)
    finger('pointerup', 180)
    expect(swipe?.hasAttribute('data-ticked')).toBe(true)
    await vi.waitFor(() => expect(todos.todo(one.id)?.done).toBe(true))
  })
  test.each([
    ['done', [40, 170, 180]],
    ['deleted', [250, 100, 60]],
  ] as const)('is %s by a swipe although the list closes as the finger lets go', async (said, [from, over, to]) => {
    const one = await made('Lock the shed')
    const finger = fingerOn(shown(View).row(one.id))
    finger('pointerdown', from)
    finger('pointermove', over)
    finger('pointerup', to)
    close?.()
    close = undefined
    await (said === 'deleted' ? gone(one.id) : vi.waitFor(() => expect(todos.todo(one.id)?.done).toBe(true)))
  })
  test('is drawn as it was until a swipe has settled, whatever is stored by then', async () => {
    const one = await made('Wind the clock')
    const { row } = shown(View)
    const finger = fingerOn(row(one.id))
    finger('pointerdown', 40)
    finger('pointermove', 170)
    finger('pointerup', 180)
    const swipe = row(one.id)?.closest<HTMLElement>('.swipe')
    await vi.waitFor(() => expect(todos.todo(one.id)?.done).toBe(true), { interval: 5 })
    flushSync()
    expect(swipe?.hasAttribute('data-ticked')).toBe(true)
    expect(row(one.id)?.classList.contains('done')).toBe(false)
    await vi.waitFor(() => expect(swipe?.hasAttribute('data-ticked')).toBe(false))
    flushSync()
    expect(row(one.id)?.classList.contains('done')).toBe(true)
  })
  test('is taken as it is stored by a second swipe before the first has settled', async () => {
    const one = await made('Fold the map')
    const { row } = shown(View)
    const finger = fingerOn(row(one.id))
    const swipe = () => {
      finger('pointerdown', 40)
      finger('pointermove', 170)
      flushSync()
      const drawn = row(one.id)?.classList.contains('done')
      finger('pointerup', 180)
      return drawn
    }
    expect(swipe()).toBe(false)
    await vi.waitFor(() => expect(todos.todo(one.id)?.done).toBe(true), { interval: 5 })
    expect(swipe()).toBe(true)
    await vi.waitFor(() => expect(todos.todo(one.id)?.done).toBe(false))
  })
  test('moves on by one date when a second swipe touches it before the first has settled', async () => {
    const one = await made('Pay the gardener')
    await todos.change(BY_HAND, one.id, { deadline: '2099-11-15', repeat: 'every month' })
    const { row } = shown(View)
    const finger = fingerOn(row(one.id))
    const said = vi.fn<(words: string) => void>()
    const taken = providePort('shell.notice', { say: said })
    const swipe = () => {
      finger('pointerdown', 40)
      finger('pointermove', 170)
      flushSync()
      const drawn = row(one.id)?.querySelector<HTMLElement>('.deadline')?.dataset.deadline
      finger('pointerup', 180)
      return drawn
    }
    expect(swipe()).toBe('2099-11-15')
    await vi.waitFor(() => expect(todos.todo(one.id)?.deadline).toBe('2099-12-15'), { interval: 5 })
    expect(swipe()).toBe('2099-12-15')
    await vi.waitFor(() => expect(said).toHaveBeenCalledWith(expect.stringContaining('is on 2099-12-15 now')))
    taken()
    expect(todos.todo(one.id)?.deadline).toBe('2099-12-15')
    const same = todos.todos.filter(({ title }) => title === one.title)
    expect(same.filter(({ done }) => done)).toHaveLength(1)
    for (const { id } of same) await todos.remove(id)
  })
  test('springs back and keeps the todo when let go early', async () => {
    const one = await made('Book the dentist')
    const { row } = shown(View)
    const finger = fingerOn(row(one.id))
    finger('pointerdown', 250, 10, 0)
    finger('pointermove', 230, 10, 200)
    finger('pointermove', 200, 10, 600)
    finger('pointerup', 200, 10, 900)
    const swipe = row(one.id)?.closest<HTMLElement>('.swipe')
    expect(swipe?.hasAttribute('data-settling')).toBe(true)
    expect(swipe?.style.getPropertyValue('--swipe-x')).toBe('0px')
    await idle(500)
    expect(todos.todo(one.id)).not.toBeNull()
    expect(todos.todo(one.id)?.done).toBe(false)
  })
  test('is taken by a second swipe from where the first left it settling, and stays with that finger', async () => {
    const one = await made('Water the plants')
    const { row } = shown(View)
    const [line, swipe] = [row(one.id), row(one.id)?.closest<HTMLElement>('.swipe')]
    if (!line || !swipe) throw new Error('no row')
    const finger = fingerOn(line)
    for (const [type, x, time] of [
      ['pointerdown', 100, 0],
      ['pointermove', 150, 400],
      ['pointerup', 150, 800],
    ] as const)
      finger(type, x, 10, time)
    line.getBoundingClientRect = () => new DOMRect(40, 0, 300, 40)
    finger('pointerdown', 200, 10, 900)
    finger('pointermove', 230, 10, 1200)
    expect(swipe.style.getPropertyValue('--swipe-x')).toBe('70px')
    await idle(500)
    expect(swipe.hasAttribute('data-dragging')).toBe(true)
    expect(swipe.style.getPropertyValue('--swipe-x')).toBe('70px')
    finger('pointermove', 290, 10, 1700)
    finger('pointerup', 290, 10, 2100)
    await vi.waitFor(() => expect(todos.todo(one.id)?.done).toBe(true))
  })
  test('is done once let go far enough, also when a short second swipe takes it before it settled', async () => {
    const one = await made('Post the letter')
    const finger = fingerOn(shown(View).row(one.id))
    for (const [type, x] of [
      ['pointerdown', 40],
      ['pointermove', 170],
      ['pointerup', 180],
    ] as const)
      finger(type, x)
    for (const [type, x] of [
      ['pointerdown', 40],
      ['pointermove', 60],
      ['pointerup', 60],
    ] as const)
      finger(type, x, 10, x * 100)
    await vi.waitFor(() => expect(todos.todo(one.id)?.done).toBe(true))
  })
  test('never takes a scroll up or down for a swipe', async () => {
    const one = await made('Pay the rent')
    const { row } = shown(View)
    const finger = fingerOn(row(one.id))
    finger('pointerdown', 100, 10)
    finger('pointermove', 106, 40)
    finger('pointermove', 260, 60)
    finger('pointerup', 280, 60)
    expect(row(one.id)?.closest<HTMLElement>('.swipe')?.dataset.swipe).toBeUndefined()
    await idle(500)
    expect(todos.todo(one.id)).not.toBeNull()
    expect(todos.todo(one.id)?.done).toBe(false)
  })
})
function fingerOn(line: HTMLElement | null, part = 'button.body') {
  const on = line?.querySelector(part)
  if (!line || !on) throw new Error('no row')
  Object.defineProperty(line, 'offsetWidth', { value: 300 })
  let at = 0
  return (type: string, x: number, y = 10, time?: number) => {
    at = time ?? at + 16
    const event = Object.assign(new MouseEvent(type, { bubbles: true, buttons: 1, clientX: x, clientY: y }), {
      pointerType: 'touch',
      pointerId: 7,
    })
    Object.defineProperty(event, 'timeStamp', { value: at })
    on.dispatchEvent(event)
  }
}
test('is drawn once in each of its columns when it settles with a swipe in both', async () => {
  const one = await made('Oil the hinge')
  await todos.change(BY_HAND, one.id, { labels: ['hall', 'shed'] })
  const { target } = shown(TodosBoard)
  const lines = () => [...target.querySelectorAll<HTMLElement>(`[data-todo="${one.id}"]`)]
  for (const line of lines()) {
    const finger = fingerOn(line)
    finger('pointerdown', 40)
    finger('pointermove', 170)
    finger('pointerup', 180)
    flushSync()
  }
  expect(lines()).toHaveLength(2)
  await vi.waitFor(() => expect(lines().map((line) => line.classList.contains('done'))).toEqual([true, true]))
})
test('a list that outlives its board draws what is stored once the board has gone with a swipe settling', async () => {
  const one = await made('Sweep the yard')
  const list = new Shown(shellWorld(() => todos.todos))
  const target = document.createElement('div')
  document.body.append(target)
  const view = mount(TodosBoard, { target, props: { shown: list } })
  flushSync()
  const finger = fingerOn(target.querySelector<HTMLElement>(`[data-todo="${one.id}"]`))
  finger('pointerdown', 40)
  finger('pointermove', 170)
  finger('pointerup', 180)
  void unmount(view)
  await vi.waitFor(() => expect(todos.todo(one.id)?.done).toBe(true))
  expect(list.todos.find(({ id }) => id === one.id)?.done).not.toBe(false)
})
test('a swipe acts past two fifths of the row or on a quick flick, and only when it is sideways', () => {
  expect(swiped(120, 4, 300)).toBe('done')
  expect(swiped(-120, 4, 300)).toBe('delete')
  expect(swiped(90, 4, 300)).toBeNull()
  expect(swiped(120, 90, 300)).toBeNull()
  expect(swiped(60, 2, 300, 1.2)).toBe('done')
  expect(swiped(-60, 2, 300, -1.2)).toBe('delete')
  expect(swiped(60, 2, 300, -1.2)).toBeNull()
  expect(swiped(30, 2, 300, 2)).toBeNull()
})
