import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { addTask, type Board, type Todo, todos } from '../../tasks-model/src/api'
import { patchTodo } from '../src/acts'
import { Carrying, columnPreview } from '../src/carrying.svelte'
import { Shown, type ShownWorld } from '../src/shown.svelte'
import { previewed } from '../src/todo-drag.svelte'
import { prompt, slotOf } from '../../ui-kit/src/api'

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
const prefix = () => `t${String(Math.random()).slice(2, 8)}`
function shownOf(mine: string, where: 'panel' | 'board' = 'board', group?: (id: string) => readonly Todo[]) {
  let board: Board = {
    grouping: 'label',
    done: false,
    anyStart: false,
    columns: { label: [], deadline: [], priority: [] },
  }
  const world: ShownWorld = {
    todos: () => todos.todos.filter((one) => one.title.startsWith(mine)),
    activeSpace: () => null,
    now: () => '2026-11-19T12:00',
    kept: () => undefined,
    keep: () => undefined,
    board: () => board,
    arrange: (next) => (board = { ...board, ...next, columns: { ...board.columns, ...next.columns } }),
  }
  const shown = new Shown(world, where)
  const carrying = new Carrying({
    shown,
    list: (key) => (where === 'panel' ? shown.todos : (shown.columns.find((one) => one.key === key)?.todos ?? [])),
    grouping: () => (where === 'panel' ? null : shown.grouping),
    ...(group ? { group } : {}),
    columnOf: (id) =>
      where === 'panel' ? '' : (shown.columns.find((one) => one.todos.some((todo) => todo.id === id))?.key ?? null),
  })
  return { shown, carrying }
}
async function made(mine: string, title: string, labels: string[] = []) {
  const one = await addTask(`${mine} ${title}`, { typed: false })
  if (!one) throw new Error('no todo')
  if (labels.length) await patchTodo(one.id, { labels })
  const held = todos.todo(one.id)
  if (!held) throw new Error('not held')
  return held
}
const titles = (list: readonly { title: string }[], mine: string) => list.map((one) => one.title.slice(mine.length + 1))
async function answered(work: Promise<void>, yes: boolean) {
  await vi.waitFor(() => expect(prompt.open && prompt.mode).toBe('confirm'))
  expect(prompt.title).toBe('Switch to manual order?')
  expect(prompt.confirmLabel).toBe('Switch')
  if (yes) prompt.submit()
  else prompt.dismiss()
  await work
}
describe('a carried todo', () => {
  test('stays in its place when lifted, and only a pointer past the middle of a card moves its place', async () => {
    const mine = prefix()
    await made(mine, 'a')
    const b = await made(mine, 'b')
    await made(mine, 'c')
    const { shown, carrying } = shownOf(mine, 'panel')
    carrying.started(b, '')
    expect(carrying.drag.spot).toEqual({ column: '', at: 1 })
    expect(titles(previewed(shown.todos, '', carrying.drag), mine)).toEqual(['a', 'b', 'c'])
    carrying.drag.clear()
    const middles = [20, 60]
    expect(slotOf(middles, 10)).toBe(0)
    expect(slotOf(middles, 40)).toBe(1)
    expect(slotOf(middles, 59)).toBe(1)
    expect(slotOf(middles, 61)).toBe(2)
  })
  test('let go keeps its preview until the todos hold the new place, so the list never shows the old one between', async () => {
    const mine = prefix()
    const a = await made(mine, 'a', ['home'])
    await made(mine, 'b', ['work'])
    await made(mine, 'c', ['work'])
    const { shown, carrying } = shownOf(mine)
    shown.setSort('manual')
    const work = () => shown.columns.find((one) => one.key === 'work')?.todos ?? []
    const shownIn = (key: string) =>
      titles(previewed(shown.columns.find((one) => one.key === key)?.todos ?? [], key, carrying.drag), mine)
    carrying.started(a, 'home')
    carrying.aim('work', work()[0]?.id ?? null, true)
    expect(shownIn('work')).toEqual(['b', 'a', 'c'])
    const seen: string[][] = []
    const clear = carrying.drag.clear.bind(carrying.drag)
    const spy = vi.spyOn(carrying.drag, 'clear').mockImplementation(() => {
      seen.push(titles(work(), mine))
      clear()
    })
    const landing = carrying.land()
    expect(carrying.drag.on).toBe(true)
    expect(carrying.drag.settling).toBe(true)
    await landing
    spy.mockRestore()
    expect(seen).toEqual([['b', 'a', 'c']])
    expect(shownIn('work')).toEqual(['b', 'a', 'c'])
    expect(shownIn('home')).toEqual([])
  })
  test('a column let go stays where it was dropped until the board holds its new place', async () => {
    const mine = prefix()
    await made(mine, 'a', ['home'])
    await made(mine, 'b', ['work'])
    const { shown, carrying } = shownOf(mine)
    const keys = () => columnPreview(shown.columns, carrying.drag).map((one) => one.key)
    expect(keys()).toEqual(['home', 'work', ''])
    carrying.drag.startColumn('work')
    carrying.drag.overColumn(0)
    let answer: () => void = () => undefined
    const told = new Promise<void>((done) => (answer = done))
    const landing = carrying.drag.settle(told.then(() => shown.moveColumn('work', 0)))
    expect(carrying.drag.settling).toBe(true)
    expect(keys()).toEqual(['work', 'home', ''])
    answer()
    await landing
    expect(carrying.drag.column).toBeNull()
    expect(keys()).toEqual(['work', 'home', ''])
  })
  test('let go further down among equals takes that place and keeps the sort', async () => {
    const mine = prefix()
    const a = await made(mine, 'a')
    await made(mine, 'b')
    await made(mine, 'c')
    const { shown, carrying } = shownOf(mine, 'panel')
    expect(titles(shown.todos, mine)).toEqual(['a', 'b', 'c'])
    carrying.started(a, '')
    carrying.aim('', shown.todos[2]?.id ?? null, true)
    expect(carrying.drag.spot).toEqual({ column: '', at: 2 })
    await carrying.land()
    expect(shown.sort).toBe('deadline')
    expect(titles(shown.todos, mine)).toEqual(['b', 'c', 'a'])
    expect(carrying.drag.on).toBe(false)
  })
  test.each(['panel', 'board'] as const)(
    'in the %s, sorted by priority, a move among the same priority keeps the sort and one past a higher priority asks to switch to manual (#2609)',
    async (where) => {
      const mine = prefix()
      const a = await made(mine, 'a', ['work'])
      const b = await made(mine, 'b', ['work'])
      const c = await made(mine, 'c', ['work'])
      await patchTodo(a.id, { priority: 3 })
      await patchTodo(b.id, { priority: 1 })
      await patchTodo(c.id, { priority: 1 })
      const { shown, carrying } = shownOf(mine, where)
      shown.setSort('priority')
      const column = where === 'panel' ? '' : 'work'
      const list = () =>
        where === 'panel' ? shown.todos : (shown.columns.find((one) => one.key === 'work')?.todos ?? [])
      expect(titles(list(), mine)).toEqual(['a', 'b', 'c'])
      const held = todos.todo(c.id)
      if (!held) throw new Error('no c')
      carrying.started(held, column)
      carrying.aim(column, b.id, false)
      await carrying.land()
      expect(shown.sort).toBe('priority')
      expect(titles(list(), mine)).toEqual(['a', 'c', 'b'])
      const low = todos.todo(b.id)
      if (!low) throw new Error('no b')
      carrying.started(low, column)
      carrying.aim(column, a.id, false)
      await answered(carrying.land(), false)
      expect(shown.sort).toBe('priority')
      expect(titles(list(), mine)).toEqual(['a', 'c', 'b'])
      expect(carrying.drag.on).toBe(false)
      const again = todos.todo(b.id)
      if (!again) throw new Error('no b')
      carrying.started(again, column)
      carrying.aim(column, a.id, false)
      await answered(carrying.land(), true)
      expect(shown.sort).toBe('manual')
      expect(titles(list(), mine)).toEqual(['b', 'a', 'c'])
      const first = todos.todo(b.id)
      if (!first) throw new Error('no b')
      carrying.started(first, column)
      carrying.aim(column, c.id, true)
      await carrying.land()
      expect(prompt.open).toBe(false)
      expect(titles(list(), mine)).toEqual(['a', 'c', 'b'])
    },
  )
  test('a step with the keyboard out of the sort asks the same, and Cancel leaves the todo where it was (#2609)', async () => {
    const mine = prefix()
    const a = await made(mine, 'a')
    const b = await made(mine, 'b')
    await patchTodo(a.id, { priority: 3 })
    const { shown, carrying } = shownOf(mine, 'panel')
    shown.setSort('priority')
    expect(titles(shown.todos, mine)).toEqual(['a', 'b'])
    await answered(carrying.step('', b.id, -1), false)
    expect(shown.sort).toBe('priority')
    expect(titles(shown.todos, mine)).toEqual(['a', 'b'])
    await answered(carrying.step('', b.id, -1), true)
    expect(shown.sort).toBe('manual')
    expect(titles(shown.todos, mine)).toEqual(['b', 'a'])
  })
  test('let go in another label column swaps its label and takes its place there', async () => {
    const mine = prefix()
    const a = await made(mine, 'a', ['home'])
    await made(mine, 'b', ['work'])
    await made(mine, 'c', ['work'])
    const { shown, carrying } = shownOf(mine)
    shown.setSort('manual')
    carrying.started(a, 'home')
    const work = shown.columns.find((one) => one.key === 'work')?.todos ?? []
    carrying.aim('work', work[0]?.id ?? null, true)
    await carrying.land()
    expect(todos.todo(a.id)?.labels).toEqual(['work'])
    expect(titles(shown.columns.find((one) => one.key === 'work')?.todos ?? [], mine)).toEqual(['b', 'a', 'c'])
  })
  test('carried with others picked, they all go into the column together in their order', async () => {
    const mine = prefix()
    const a = await made(mine, 'a', ['home'])
    const b = await made(mine, 'b', ['home'])
    await made(mine, 'c', ['home'])
    await made(mine, 'd', ['work'])
    const { shown, carrying } = shownOf(mine, 'board', (id) => (id === a.id || id === b.id ? [a, b] : []))
    shown.setSort('manual')
    carrying.started(b, 'home')
    expect(carrying.drag.carries(a.id)).toBe(true)
    carrying.aim('work', null, true)
    await carrying.land()
    expect([a, b].map((one) => todos.todo(one.id)?.labels)).toEqual([['work'], ['work']])
    expect(titles(shown.columns.find((one) => one.key === 'work')?.todos ?? [], mine)).toEqual(['d', 'a', 'b'])
    expect(titles(shown.columns.find((one) => one.key === 'home')?.todos ?? [], mine)).toEqual(['c'])
  })
  test('in the panel grouped by label, a todo let go in another group takes its label', async () => {
    const mine = prefix()
    const a = await made(mine, 'a', ['home'])
    await made(mine, 'b', ['work'])
    const { shown } = shownOf(mine, 'panel')
    shown.setGroup('label')
    const carrying = new Carrying({
      shown,
      list: (key) => shown.groups.find((one) => one.key === key)?.todos ?? [],
      grouping: () => shown.group,
    })
    expect(shown.groups.map((one) => one.key)).toEqual(['home', 'work', ''])
    carrying.started(a, 'home')
    carrying.aim('work', null, true)
    await carrying.land()
    expect(todos.todo(a.id)?.labels).toEqual(['work'])
  })
  test('let go in a priority column takes that priority', async () => {
    const mine = prefix()
    const a = await made(mine, 'a')
    const { shown, carrying } = shownOf(mine)
    shown.setGrouping('priority')
    carrying.started(a, '0')
    carrying.aim('3', null, true)
    await carrying.land()
    expect(todos.todo(a.id)?.priority).toBe(3)
  })
  test('let go where it was changes nothing', async () => {
    const mine = prefix()
    const a = await made(mine, 'a')
    await made(mine, 'b')
    const { shown, carrying } = shownOf(mine, 'panel')
    const order = todos.todo(a.id)?.order
    carrying.started(a, '')
    carrying.aim('', shown.todos[1]?.id ?? null, false)
    await carrying.land()
    expect(todos.todo(a.id)?.order).toBe(order)
    expect(shown.sort).toBe('deadline')
  })
  test('moves one step with the keyboard', async () => {
    const mine = prefix()
    await made(mine, 'a')
    const b = await made(mine, 'b')
    const { shown, carrying } = shownOf(mine, 'panel')
    await carrying.step('', b.id, -1)
    expect(titles(shown.todos, mine)).toEqual(['b', 'a'])
  })
  test('carried from the panel onto a board column takes that column', async () => {
    const mine = prefix()
    const a = await made(mine, 'a')
    await made(mine, 'b', ['work'])
    const { carrying } = shownOf(mine)
    carrying.started(a, 'panel:')
    carrying.aim('work', null, true)
    await carrying.land()
    expect(todos.todo(a.id)?.labels).toEqual(['work'])
  })
})
describe('a label made after the columns were arranged', () => {
  test('gets its column just before No label, which stays last', async () => {
    const mine = prefix()
    const { shown } = shownOf(mine)
    await made(mine, 'Water the plants', ['home'])
    await made(mine, 'Read a book', ['books'])
    await made(mine, 'Loose end')
    await shown.moveColumn('home', 0)
    expect(shown.columns.map((one) => one.name)).toEqual(['home', 'books', 'No label'])
    await made(mine, 'Write the report', ['work'])
    expect(shown.columns.map((one) => one.name)).toEqual(['home', 'books', 'work', 'No label'])
  })
})
