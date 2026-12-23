import { describe, expect, test } from 'vitest'
import { type StoreWorld, type Todo, TodoStore } from '../src/api'
import { MemoryTodoDisk, MemoryTodoServer } from '../src/fake-server'
import {
  boardOf,
  GROUPINGS,
  columnPatch,
  columnsOf,
  dayAfter,
  dueOf,
  movedColumns,
  movedPatch,
  orderedColumns,
} from '../src/board'

const TODAY = '2026-11-19'
const NOW = `${TODAY}T12:00`
const todo = (over: Partial<Todo>): Todo => ({
  id: 'x',
  title: 'a todo',
  description: '',
  labels: [],
  start: null,
  startTime: null,
  deadline: null,
  deadlineTime: null,
  priority: 0,
  done: false,
  doneAt: null,
  subtasks: [],
  repeat: null,
  order: 0,
  created: 0,
  ...over,
})
const keys = (columns: ReturnType<typeof columnsOf>) => columns.map((one) => [one.key, one.todos.map((t) => t.id)])
describe('the board', () => {
  test('counts days across a month and a year', () => {
    expect(dayAfter('2026-11-30', 1)).toBe('2026-12-01')
    expect(dayAfter('2026-12-31', 1)).toBe('2027-01-01')
    const due = (deadline: string | null, deadlineTime: string | null = null) => dueOf({ deadline, deadlineTime }, NOW)
    expect(due('2026-11-18')).toBe('overdue')
    expect(due(TODAY)).toBe('today')
    expect(due(TODAY, '11:59')).toBe('overdue')
    expect(due(TODAY, '12:00')).toBe('today')
    expect(due('2026-11-20')).toBe('tomorrow')
    expect(due('2026-11-26')).toBe('week')
    expect(due('2026-11-27')).toBe('later')
    expect(due(null)).toBe('none')
  })
  test('groups by label, deadline and priority, never by space, with an empty column to drop or add into', () => {
    const all = [
      todo({ id: 'a', labels: ['work'], deadline: '2026-11-10', priority: 3 }),
      todo({ id: 'b', deadline: TODAY, priority: 1 }),
      todo({ id: 'c', deadline: '2027-02-01' }),
    ]
    expect(keys(columnsOf(all, 'label', NOW))).toEqual([
      ['work', ['a']],
      ['', ['b', 'c']],
    ])
    expect(keys(columnsOf([], 'label', NOW))).toEqual([['', []]])
    expect(keys(columnsOf(all, 'deadline', NOW))).toEqual([
      ['overdue', ['a']],
      ['today', ['b']],
      ['tomorrow', []],
      ['week', []],
      ['later', ['c']],
      ['none', []],
    ])
    expect(columnsOf(all.slice(1, 2), 'deadline', NOW)[0]?.key).toBe('today')
    expect(keys(columnsOf(all, 'priority', NOW))).toEqual([
      ['3', ['a']],
      ['2', []],
      ['1', ['b']],
      ['0', ['c']],
    ])
  })
  test('a board kept by an older version, grouped by space or ignoring start dates, opens grouped by label without either', () => {
    expect([...GROUPINGS]).toEqual(['label', 'deadline', 'priority'])
    const old = boardOf({ kind: 'todo-board', grouping: 'space', anyStart: true, space: ['home'], label: ['work'] })
    expect(old).toEqual({ grouping: 'label', done: false, columns: { label: ['work'], deadline: [], priority: [] } })
  })
  test('a column + gives a new todo the value of its column', () => {
    expect(columnPatch('label', 'work', TODAY)).toEqual({ labels: ['work'] })
    expect(columnPatch('label', '', TODAY)).toEqual({ labels: [] })
    expect(columnPatch('priority', '2', TODAY)).toEqual({ priority: 2 })
    expect(columnPatch('deadline', 'today', TODAY)).toEqual({ deadline: TODAY })
    expect(columnPatch('deadline', 'tomorrow', TODAY)).toEqual({ deadline: '2026-11-20' })
    expect(columnPatch('deadline', 'week', TODAY)).toEqual({ deadline: '2026-11-21' })
    expect(columnPatch('deadline', 'later', TODAY)).toEqual({ deadline: '2026-11-27' })
    expect(columnPatch('deadline', 'none', TODAY)).toEqual({ deadline: null })
    expect(columnPatch('deadline', 'overdue', TODAY)).toBeNull()
  })
  test('a todo dragged to another column takes its value, and a label swaps for the new one', () => {
    const one = todo({ labels: ['work', 'calls'], deadline: '2026-11-22' })
    expect(movedPatch(one, 'label', 'work', 'home', NOW)).toEqual({ labels: ['calls', 'home'] })
    expect(movedPatch(one, 'label', 'work', '', NOW)).toEqual({ labels: [] })
    expect(movedPatch(todo({}), 'label', '', 'home', NOW)).toEqual({ labels: ['home'] })
    expect(movedPatch(one, 'deadline', 'week', 'today', NOW)).toEqual({ deadline: TODAY })
    expect(movedPatch(one, 'deadline', 'later', 'week', NOW)).toBeNull()
    expect(movedPatch(one, 'priority', '0', '3', NOW)).toEqual({ priority: 3 })
    expect(movedPatch(todo({ labels: ['home'] }), 'label', null, 'home', NOW)).toBeNull()
    expect(movedPatch(todo({ priority: 3 }), 'priority', null, '3', NOW)).toBeNull()
    const timed = (deadlineTime: string) => todo({ deadline: '2026-11-18', deadlineTime })
    expect(movedPatch(timed('13:00'), 'deadline', 'overdue', 'today', NOW)).toEqual({ deadline: TODAY })
    expect(movedPatch(timed('11:00'), 'deadline', 'overdue', 'today', NOW)).toEqual({
      deadline: TODAY,
      deadlineTime: null,
    })
  })
  test('columns follow a kept order, and new ones come after in their own order', () => {
    const columns = columnsOf([todo({ id: 'a', labels: ['b'] }), todo({ id: 'c', labels: ['a', 'c'] })], 'label', NOW)
    expect(orderedColumns(columns, ['c', 'b']).map((one) => one.key)).toEqual(['c', 'b', 'a', ''])
    const shown = ['3', '2', '1', '0']
    expect(movedColumns([], 'priority', shown, shown, '0', 0)).toEqual(['0', '3', '2', '1'])
    expect(movedColumns([], 'priority', [], shown, '3', 9)).toEqual(['2', '1', '0', '3'])
    expect(movedColumns([], 'label', ['a', 'b', 'c', ''], ['c', ''], '', 0)).toEqual(['a', 'b', '', 'c'])
  })
  test('a new label column comes just before No label, which stays last, unless the column was moved', () => {
    const columns = columnsOf(
      [todo({ id: 'a', labels: ['home'] }), todo({ id: 'b', labels: ['work'] }), todo({ id: 'c' })],
      'label',
      NOW,
    )
    expect(orderedColumns(columns, ['home', '']).map((one) => one.key)).toEqual(['home', 'work', ''])
    expect(orderedColumns(columns, ['', 'home']).map((one) => one.key)).toEqual(['work', '', 'home'])
    expect(orderedColumns(columns, ['home', '', 'work']).map((one) => one.key)).toEqual(['home', '', 'work'])
  })
  test('is synced between two devices of one user and is never a todo', async () => {
    const server = new MemoryTodoServer()
    const store = () => {
      let clock = 1
      const world: StoreWorld = {
        openDisk: async () => new MemoryTodoDisk(),
        now: () => (clock += 1),
        channel: () => null,
        warn: () => undefined,
        later: () => () => undefined,
      }
      return new TodoStore(world)
    }
    const one = store()
    const two = store()
    await one.opened({ owner: 'u', server: server.forUser('u'), device: 'one' })
    await two.opened({ owner: 'u', server: server.forUser('u'), device: 'two' })
    const board = { ...boardOf(null), grouping: 'priority' as const, done: true }
    await one.arrange({ ...board, columns: { ...board.columns, priority: ['0', '3'] } })
    await one.exchange()
    await two.exchange()
    expect(two.board.grouping).toBe('priority')
    expect(two.board.done).toBe(true)
    expect(two.board.columns.priority).toEqual(['0', '3'])
    expect(two.todos).toEqual([])
  })
  test('a deleted todo comes back on undo', async () => {
    const world: StoreWorld = {
      openDisk: async () => new MemoryTodoDisk(),
      now: () => Date.now(),
      channel: () => null,
      warn: () => undefined,
      later: () => () => undefined,
    }
    const store = new TodoStore(world)
    await store.opened({ owner: null, server: null, device: 'd' })
    const made = await store.add({ title: 'Keep me' })
    if (!made.ok) throw new Error('not made')
    await store.remove(made.value.id)
    expect(store.todo(made.value.id)).toBeNull()
    const back = await store.restore(made.value.id)
    expect(back.ok && back.value.title).toBe('Keep me')
  })
})
