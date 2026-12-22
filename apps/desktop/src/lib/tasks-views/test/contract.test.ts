import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { noteLink, openNote } from '../src/notes'
import { Shown, type ShownWorld, SORT_NAMES } from '../src/shown.svelte'

const TODAY = '2026-11-14'
interface Fake {
  id: string
  title: string
  description: string
  labels: string[]
  start: string | null
  startTime: string | null
  deadline: string | null
  deadlineTime: string | null
  priority: 0 | 1 | 2 | 3
  done: boolean
  doneAt: number | null
  subtasks: never[]
  repeat: string | null
  order: number
  created: number
}
const todo = (over: Partial<Fake>): Fake => ({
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
const plain = (): ReturnType<ShownWorld['board']> => ({
  grouping: 'label',
  done: false,
  columns: { label: [], deadline: [], priority: [] },
})
function world(list: Fake[], active: string | null = 'home') {
  let kept: unknown = undefined
  let board = plain()
  const made: ShownWorld = {
    todos: () => list,
    activeSpace: () => (active === null ? null : { id: active, name: `Space ${active}` }),
    now: () => `${TODAY}T12:00`,
    kept: () => kept,
    keep: (value) => (kept = value),
    board: () => board,
    arrange: (next) => (board = { ...board, ...next, columns: { ...board.columns, ...next.columns } }),
  }
  return { world: made, read: () => kept, board: () => board }
}
describe('tasks-views contract', () => {
  test('a note chip opens the note where the app has notes, and elsewhere is a link into Orden Notes by the note’s name', async () => {
    const asked: string[] = []
    const unbind = providePort('todos.notes', { open: (name) => Promise.resolve(void asked.push(name)) })
    await openNote('Plan')
    unbind()
    expect(asked).toEqual(['Plan'])
    expect(noteLink('Trip plans#Packing|what to pack')).toBe('orden://open?path=Trip%20plans')
    expect(noteLink('A&B')).toBe('orden://open?path=A%26B')
  })
  test('a file name is shown through the one shownName, no view strips a suffix of its own', () => {
    const src = join(import.meta.dirname, '..', 'src')
    for (const name of readdirSync(src)) {
      const text = readFileSync(join(src, name), 'utf8')
      expect(/\.replace\(\/[^/]*\\\.(md|canvas|base|pages|term|chat|url|webloc)/.test(text), name).toBe(false)
    }
  })
  test('a todo row keeps the app ring on its body, rounded like the card, never a square box on its text', () => {
    const row = readFileSync(join(import.meta.dirname, '..', 'src', 'TodoRow.svelte'), 'utf8')
    expect(row).toMatch(/\.body \{\s*border-radius: var\(--radius-sm\);/)
    expect(row).not.toMatch(/focus-visible/)
  })
  test('the todo sheet draws no line above its foot of Do with AI and Delete todo', () => {
    const editor = readFileSync(join(import.meta.dirname, '..', 'src', 'TodoEditor.svelte'), 'utf8')
    const foot = /\.foot \{([^}]*)\}/.exec(editor)?.[1] ?? ''
    expect(foot).toContain('display: flex')
    expect(foot).not.toMatch(/border/)
  })
  test('a priority takes its tone only from the model, no view keeps its own table of tones', () => {
    const src = join(import.meta.dirname, '..', 'src')
    for (const name of readdirSync(src)) {
      const text = readFileSync(join(src, name), 'utf8')
      expect(/callout-(note|warning)|canvas-\d|TONES/.test(text), name).toBe(false)
    }
  })
  test('the module reads the model, the motion, the shortcuts, the shared controls and the shell parts it borrows only through their apis', () => {
    const src = join(import.meta.dirname, '..', 'src')
    for (const name of readdirSync(src)) {
      const text = readFileSync(join(src, name), 'utf8')
      const imports = [...text.matchAll(/from '([^']+)'/g)].map((m) => m[1] ?? '')
      for (const one of imports) {
        const allowed =
          one.startsWith('./') ||
          one === 'lucide' ||
          one.startsWith('lucide/dist/esm/icons/') ||
          one === 'svelte' ||
          one === '@orden/contracts' ||
          one === '@orden/bases/language' ||
          one === 'svelte/easing' ||
          one === 'svelte/reactivity' ||
          one === '../../tasks-model/src/api' ||
          one === '../../platform/src/api' ||
          one === '../../ui-controls/src/api' ||
          one === '../../ui-kit/src/api' ||
          one === 'svelte/animate' ||
          one === '../../windows/src/api' ||
          one === '../../undo-toast/src/api' ||
          one === '../../tree/src/api' ||
          one === '../../mascot/src/api'
        expect(allowed, `${name} imports ${one}`).toBe(true)
      }
    }
  })
  test('the window offers exactly deadline, priority, recently added, title and manual sorting, deadline by default', () => {
    const { world: w } = world([])
    const shown = new Shown(w)
    expect(Object.keys(SORT_NAMES)).toEqual(['deadline', 'priority', 'added', 'title', 'manual'])
    expect(shown.sort).toBe('deadline')
  })
  test('the sort and the label filter are kept between openings, kept apart for the panel and the board, and an old kept "only this space" is left out (#2505)', () => {
    const { world: w, read } = world([todo({ id: 'a', labels: ['x'] }), todo({ id: 'b' })])
    w.keep({ onlySpace: true, sort: 'deadline', done: false })
    const first = new Shown(w)
    expect(first.todos.map((t) => t.id)).toEqual(['a', 'b'])
    first.setSort('manual')
    first.setLabel('x')
    expect(read()).toEqual({
      sort: 'manual',
      boardSort: 'deadline',
      done: false,
      group: null,
      folded: [],
      label: 'x',
      boardLabel: null,
    })
    const second = new Shown(w)
    expect(second.sort).toBe('manual')
    expect(second.label).toBe('x')
    expect(second.todos.map((t) => t.id)).toEqual(['a'])
    const board = new Shown(w, 'board')
    expect(board.label).toBeNull()
    expect(board.sort).toBe('deadline')
    board.setSort('title')
    expect(new Shown(w, 'board').sort).toBe('title')
    expect(new Shown(w).sort).toBe('manual')
  })
  test('the label dropdown lists only labels carried by shown todos', () => {
    const { world: w } = world([
      todo({ id: 'a', labels: ['errand'] }),
      todo({ id: 'b', labels: ['meeting'] }),
      todo({ id: 'c', labels: ['later'], start: '2026-12-01' }),
    ])
    const shown = new Shown(w)
    expect(shown.labels).toEqual(['errand', 'meeting'])
  })
  test('a chosen label that no todo carries any more falls back to all labels', () => {
    const list = [todo({ id: 'a', labels: ['x'] }), todo({ id: 'b' })]
    const { world: w } = world(list)
    const shown = new Shown(w)
    shown.setLabel('x')
    expect(shown.todos.map((t) => t.id)).toEqual(['a'])
    list.shift()
    expect(shown.filter.label).toBeNull()
    expect(shown.todos.map((t) => t.id)).toEqual(['b'])
  })
  test('the board groups by label with the unlabeled column last and follows the sort', () => {
    const { world: w } = world([
      todo({ id: 'a', labels: ['work'], deadline: '2026-11-20', order: 2 }),
      todo({ id: 'b', labels: ['work'], deadline: '2026-11-16', order: 1 }),
      todo({ id: 'c', order: 0 }),
    ])
    const shown = new Shown(w, 'board')
    expect(shown.columns.map((g) => [g.key, g.todos.map((t) => t.id)])).toEqual([
      ['work', ['b', 'a']],
      ['', ['c']],
    ])
    shown.setSort('manual')
    expect(shown.columns[0]?.todos.map((t) => t.id)).toEqual(['b', 'a'])
  })
  test('a todo has no space, and the board cannot group by one', () => {
    const { world: w } = world([todo({ id: 'a' })], null)
    const shown = new Shown(w, 'board')
    expect(Object.keys(shown.todos[0] ?? {})).not.toContain('space')
    expect(shown.space).toBeNull()
    expect(shown.todos.map((t) => t.id)).toEqual(['a'])
  })
  test('the panel sorts inside each group, and a board kept before the panel had its own sort keeps it (#2590)', () => {
    const { world: w } = world([
      todo({ id: 'a', title: 'apples', labels: ['x'], created: 1 }),
      todo({ id: 'b', title: 'walk', labels: ['x'], created: 2 }),
      todo({ id: 'c', title: 'zoo', created: 3 }),
      todo({ id: 'd', title: 'bake', created: 4 }),
    ])
    w.keep({ sort: 'priority' })
    expect(new Shown(w, 'board').sort).toBe('priority')
    const shown = new Shown(w)
    shown.setGroup('label')
    const groups = () => shown.groups.map((one) => [one.key, one.todos.map((t) => t.id)])
    shown.setSort('title')
    expect(groups()).toEqual([
      ['x', ['a', 'b']],
      ['', ['d', 'c']],
    ])
    shown.setSort('added')
    expect(groups()).toEqual([
      ['x', ['b', 'a']],
      ['', ['d', 'c']],
    ])
    shown.setSort('manual')
    expect(groups()).toEqual([
      ['x', ['a', 'b']],
      ['', ['c', 'd']],
    ])
  })
  test('the panel groups by none, label, deadline or priority, and keeps its grouping and folded groups on this device', () => {
    const { world: w, read } = world([todo({ id: 'a', labels: ['x'] }), todo({ id: 'b' })])
    const first = new Shown(w)
    expect(first.group).toBeNull()
    expect(first.groups).toEqual([])
    first.setGroup('label')
    first.fold('x')
    expect(first.groups.map((one) => [one.key, one.todos.map((t) => t.id)])).toEqual([
      ['x', ['a']],
      ['', ['b']],
    ])
    expect(read()).toMatchObject({ group: 'label', folded: ['x'] })
    const second = new Shown(w)
    expect(second.group).toBe('label')
    expect(second.folded).toEqual(['x'])
    second.fold('x')
    expect(new Shown(w).folded).toEqual([])
  })
  test('a fold folds or opens only its own group, so windows folding in turn keep each other’s folds', () => {
    const { world: w } = world([todo({ id: 'a', deadline: TODAY }), todo({ id: 'b', deadline: '2026-12-30' })])
    const one = new Shown(w)
    const two = new Shown(w)
    one.setGroup('deadline')
    one.fold('today')
    two.fold('later')
    expect(new Shown(w).folded).toEqual(['today', 'later'])
    one.fold('today')
    expect(new Shown(w).folded).toEqual(['later'])
    two.fold('none')
    expect(new Shown(w).folded).toEqual(['later', 'none'])
  })
  test('done todos stay hidden until Show done is on, and one just ticked lingers a moment where it stood', () => {
    vi.useFakeTimers()
    const list = [todo({ id: 'a', done: true, doneAt: 1 }), todo({ id: 'b' })]
    const { world: w, read } = world(list)
    const shown = new Shown(w)
    expect(shown.todos.map((t) => t.id)).toEqual(['b'])
    shown.linger('a', 500)
    expect(shown.todos.map((t) => t.id)).toEqual(['a', 'b'])
    vi.advanceTimersByTime(600)
    expect(shown.todos.map((t) => t.id)).toEqual(['b'])
    shown.setShowDone(true)
    expect(shown.todos.map((t) => t.id)).toEqual(['b', 'a'])
    expect(read()).toEqual({
      sort: 'deadline',
      boardSort: 'deadline',
      done: true,
      group: null,
      folded: [],
      label: null,
      boardLabel: null,
    })
    vi.useRealTimers()
  })
  test('at any day travelled to, every view shows what it would show if it were opened on that day', () => {
    let seed = 1809
    const upTo = (most: number) => (seed = (seed * 48271) % 2147483647) % most
    const pick = <T>(all: readonly T[]) => all[upTo(all.length)] as T
    const dayAt = (ahead: number) => new Date(Date.UTC(2026, 10, 14 + ahead)).toISOString().slice(0, 10)
    const moment = () => (upTo(3) ? { day: dayAt(upTo(60) - 10), time: pick([null, '09:00', '18:30']) } : null)
    const seen = (shown: Shown) => ({
      now: shown.now,
      today: shown.today,
      filter: shown.filter,
      labels: shown.labels,
      todos: shown.todos.map((one) => one.id),
      columns: shown.columns.map((one) => [one.key, one.todos.map((two) => two.id)]),
      groups: shown.groups.map((one) => [one.key, one.todos.map((two) => two.id)]),
    })
    for (let round = 0; round < 60; round += 1) {
      const list = Array.from({ length: 12 }, (_, at) => {
        const [start, deadline] = [moment(), moment()]
        return todo({
          id: `t${String(at)}`,
          labels: pick([[], ['x'], ['x', 'y']]),
          start: start?.day ?? null,
          startTime: start?.time ?? null,
          deadline: deadline?.day ?? null,
          deadlineTime: deadline?.time ?? null,
          priority: pick([0, 1, 2, 3] as const),
          done: upTo(4) === 0,
          repeat: pick([null, 'every week']),
          order: at,
        })
      })
      const clock = pick(['00:00', '12:00', '23:59'])
      const { world: here } = world(list)
      here.now = () => `${TODAY}T${clock}`
      here.arrange({ grouping: pick(['label', 'deadline', 'priority'] as const), done: upTo(2) === 0 })
      for (const where of ['panel', 'board'] as const) {
        const travelling = new Shown(here, where)
        travelling.setGroup(pick(['label', 'deadline', 'priority'] as const))
        travelling.setSort(pick(['deadline', 'priority', 'manual'] as const))
        travelling.setLabel(pick([null, 'x', 'y']))
        for (const day of [dayAt(1), dayAt(upTo(60) + 1)]) {
          travelling.travel(day)
          expect(travelling.travelled).toBe(day)
          expect(seen(travelling)).toEqual(seen(new Shown({ ...here, now: () => `${day}T${clock}` }, where)))
        }
        travelling.travel(null)
        expect(seen(travelling)).toEqual(seen(new Shown(here, where)))
      }
    }
  })
  test('a day travelled to is kept nowhere, and is over once it is today', () => {
    const { world: w, read, board } = world([todo({ id: 'a', start: '2026-11-20' })])
    const before = board()
    const shown = new Shown(w, 'board')
    shown.travel('2026-11-20')
    expect(shown.todos.map((t) => t.id)).toEqual(['a'])
    expect([read(), board(), new Shown(w, 'board').travelled]).toEqual([undefined, before, null])
    w.now = () => '2026-11-20T08:00'
    expect([shown.travelled, shown.now]).toEqual([null, '2026-11-20T08:00'])
    w.now = () => '2026-11-21T08:00'
    expect([shown.travelled, shown.now]).toEqual([null, '2026-11-21T08:00'])
  })
  test('the board keeps its grouping, Show done and column order in the synced board', () => {
    const list = [
      todo({ id: 'a', labels: ['x'] }),
      todo({ id: 'b', labels: ['y'] }),
      todo({ id: 'c', start: TODAY, priority: 3 }),
    ]
    const { world: w, board } = world(list)
    const shown = new Shown(w, 'board')
    expect(shown.columns.map((one) => one.key)).toEqual(['x', 'y', ''])
    void shown.moveColumn('y', 0)
    expect(board().columns.label).toEqual(['y', 'x', ''])
    expect(shown.columns.map((one) => one.key)).toEqual(['y', 'x', ''])
    shown.setGrouping('priority')
    expect(board().grouping).toBe('priority')
    expect(shown.columns.map((one) => [one.name, one.todos.map((t) => t.id)])).toEqual([
      ['High', ['c']],
      ['Medium', []],
      ['Low', []],
      ['No priority', ['a', 'b']],
    ])
    shown.setShowDone(true)
    expect(board().done).toBe(true)
    expect(new Shown(w).showDone).toBe(false)
  })
  test('moving a column changes only its own place, every other column of the grouping keeps its place, shown or not', async () => {
    const late = todo({ id: 'late', deadline: '2026-11-01' })
    const list = [
      todo({ id: 'a', labels: ['home', 'garden'] }),
      todo({ id: 'b', labels: ['books'], priority: 2 }),
      todo({ id: 'c', labels: ['work'], deadline: '2026-11-15' }),
      todo({ id: 'd', deadline: '2026-12-30' }),
    ]
    const { world: w, board } = world(list)
    const shown = new Shown(w, 'board')
    const whole = new Shown({ ...w, kept: () => undefined, keep: () => undefined }, 'board')
    const every = () => {
      list.push(late)
      const keys = whole.columns.map((one) => one.key)
      list.pop()
      return keys
    }
    for (const [saved, grouping] of [
      [[], 'label'],
      [['books', 'gone', '', 'home'], 'label'],
      [[], 'deadline'],
      [[], 'priority'],
    ] as const) {
      w.arrange({ ...board(), columns: { ...board().columns, [grouping]: saved } })
      shown.setGrouping(grouping)
      for (const label of ['work', null]) {
        shown.setLabel(label)
        const count = shown.columns.length
        for (let to = 0; to < count; to += 1) {
          for (let at = 0; at < count; at += 1) {
            const seen = shown.columns.map((one) => one.key)
            const key = seen[at] ?? ''
            const others = every().filter((one) => one !== key)
            await shown.moveColumn(key, to)
            const rest = seen.filter((one) => one !== key)
            expect(shown.columns.map((one) => one.key)).toEqual([...rest.slice(0, to), key, ...rest.slice(to)])
            expect(every().filter((one) => one !== key)).toEqual(others)
          }
        }
      }
    }
    expect(board().columns.label).toContain('gone')
  })
})
