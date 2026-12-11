import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { addTask, type Board, type Todo, todos } from '../../tasks-model/src/api'
import { linkNotes, patchTodo, removeTodo } from '../src/acts'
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
  test('carried with others picked in its column, each leaves that column even when it shows in an earlier one too', async () => {
    const mine = prefix()
    const a = await made(mine, 'a', ['work'])
    const b = await made(mine, 'b', ['home', 'work'])
    await made(mine, 'c', ['x'])
    const picked = [a.id, b.id]
    const { shown, carrying } = shownOf(mine, 'board', (id) =>
      shown.todos.filter((one) => (picked.includes(id) ? picked : [id]).includes(one.id)),
    )
    await shown.moveColumn('home', 0)
    expect(shown.columns.map((one) => one.key)).toEqual(['home', 'work', 'x', ''])
    carrying.started(a, 'work')
    carrying.aim('x', null, true)
    await carrying.land()
    expect([a, b].map((one) => todos.todo(one.id)?.labels)).toEqual([['x'], ['home', 'x']])
  })
  test.each([false, true])(
    'let go in another column, a carried todo keeps a label it was given while it was carried (with another picked: %s)',
    async (both) => {
      const mine = prefix()
      const a = await made(mine, 'a', ['work'])
      const b = await made(mine, 'b', ['work'])
      await made(mine, 'c', ['home'])
      const picked = both ? [a.id, b.id] : [a.id]
      const { shown, carrying } = shownOf(mine, 'board', (id) =>
        shown.todos.filter((one) => (picked.includes(id) ? picked : [id]).includes(one.id)),
      )
      carrying.started(a, 'work')
      for (const id of picked) await patchTodo(id, { labels: ['work', 'new'] })
      carrying.aim('home', null, true)
      await carrying.land()
      expect(picked.map((id) => todos.todo(id)?.labels)).toEqual(picked.map(() => ['new', 'home']))
    },
  )
  test('let go while a label it was given is still being written, a carried todo keeps that label', async () => {
    const mine = prefix()
    const a = await made(mine, 'a', ['work'])
    await made(mine, 'c', ['home'])
    const { carrying } = shownOf(mine, 'board')
    carrying.started(a, 'work')
    carrying.aim('home', null, true)
    await Promise.all([patchTodo(a.id, (now) => ({ labels: [...now.labels, 'new'] })), carrying.land()])
    expect(todos.todo(a.id)?.labels).toEqual(['new', 'home'])
  })
  test('a carried todo deleted before it is let go makes the whole drop do nothing', async () => {
    const mine = prefix()
    const a = await made(mine, 'a', ['work'])
    const b = await made(mine, 'b', ['work'])
    const c = await made(mine, 'c', ['work'])
    await made(mine, 'd', ['home'])
    const picked = [a.id, b.id, c.id]
    const { shown, carrying } = shownOf(mine, 'board', (id) =>
      shown.todos.filter((one) => (picked.includes(id) ? picked : [id]).includes(one.id)),
    )
    carrying.started(a, 'work')
    await removeTodo(a.id)
    carrying.aim('home', null, true)
    await carrying.land()
    expect(todos.todo(a.id)).toBeNull()
    expect([b, c].map((one) => todos.todo(one.id)?.labels)).toEqual([['work'], ['work']])
    expect(carrying.drag.on).toBe(false)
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
  test('carried in from another view keeps every label, even one named like the group it left', async () => {
    const mine = prefix()
    const both = await made(mine, 'both', ['today', 'work'])
    const one = await made(mine, 'one', ['work'])
    await made(mine, 'home', ['home'])
    for (const id of [both.id, one.id]) await patchTodo(id, { deadline: '2026-11-19' })
    const { shown: panel } = shownOf(mine, 'panel')
    panel.setGroup('deadline')
    const from = new Carrying({
      shown: panel,
      list: (key) => panel.groups.find((group) => group.key === key)?.todos ?? [],
      grouping: () => panel.group,
    })
    const { carrying: board } = shownOf(mine)
    for (const [todo, column, labels] of [
      [both, 'home', ['today', 'work', 'home']],
      [one, 'today', ['work', 'today']],
    ] as const) {
      const held = todos.todo(todo.id)
      if (!held) throw new Error('not held')
      from.started(held, 'today')
      board.aim(column, null, true)
      await board.land()
      expect(todos.todo(todo.id)?.labels).toEqual(labels)
    }
  })
  test('carried in from another view grouped the same way swaps the value of the group it left, as within one view', async () => {
    const mine = prefix()
    const a = await made(mine, 'a', ['work', 'x'])
    const b = await made(mine, 'b', ['work'])
    await made(mine, 'home', ['home'])
    const { shown: panel } = shownOf(mine, 'panel')
    panel.setGroup('label')
    const picked = [a.id, b.id]
    const from = new Carrying({
      shown: panel,
      list: (key) => panel.groups.find((group) => group.key === key)?.todos ?? [],
      grouping: () => panel.group,
      group: (id) => panel.todos.filter((one) => (picked.includes(id) ? picked : [id]).includes(one.id)),
      columnOf: (id) => panel.groups.find((group) => group.todos.some((one) => one.id === id))?.key ?? null,
    })
    const { shown, carrying: board } = shownOf(mine, 'board', (id) => shown.todos.filter((one) => one.id === id))
    from.started(a, 'work')
    board.aim('home', null, true)
    await board.land()
    expect([a, b].map((one) => todos.todo(one.id)?.labels)).toEqual([['x', 'home'], ['home']])
  })
  test.each([null, 'home'])(
    'several picked in one view all go when let go in another, also those it does not show (filter %s)',
    async (filter) => {
      const mine = prefix()
      const a = await made(mine, 'a', ['x'])
      const b = await made(mine, 'b', ['y'])
      await made(mine, 'c', ['home'])
      const { shown: panel } = shownOf(mine, 'panel')
      const picked = [a.id, b.id]
      const from = new Carrying({
        shown: panel,
        list: () => panel.todos,
        grouping: () => null,
        group: (id) => panel.todos.filter((one) => (picked.includes(id) ? picked : [id]).includes(one.id)),
      })
      const { shown, carrying: board } = shownOf(mine, 'board', (id) => shown.todos.filter((one) => one.id === id))
      shown.setLabel(filter)
      from.started(a, 'panel:')
      expect(board.drag.carries(b.id)).toBe(true)
      board.aim('home', null, true)
      await board.land()
      expect([a, b].map((one) => todos.todo(one.id)?.labels)).toEqual([
        ['x', 'home'],
        ['y', 'home'],
      ])
    },
  )
})
describe('a note dropped on a todo', () => {
  test('adds its link to the description as it is now, not as the row last showed it', async () => {
    const mine = prefix()
    const a = await made(mine, 'a')
    await patchTodo(a.id, { description: 'call first' })
    await linkNotes(a, ['Plan'])
    expect(todos.todo(a.id)?.description).toBe('call first\n[[Plan]]')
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
