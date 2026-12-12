import { describe, expect, test } from 'vitest'
import {
  askedOf,
  backOf,
  countsOf,
  groupsOf,
  pageOf,
  pickedTodos,
  placeOf,
  planOf,
  pressesOf,
  REMIND_BEFORE,
  remindWords,
  sharedWords,
  TodoNav,
  VIEWS,
  WIDE,
  widgetOf,
} from '../src/api'

const TODAY = '2026-11-28'
const NOW = `${TODAY}T12:00`
let made = 0
const todo = (over: Record<string, unknown> = {}) => ({
  id: `t${String(++made)}`,
  title: 'a todo',
  description: '',
  labels: [] as string[],
  start: null as string | null,
  startTime: null,
  deadline: null as string | null,
  deadlineTime: null,
  priority: 0 as const,
  done: false,
  doneAt: null,
  subtasks: [],
  repeat: null,
  order: made,
  created: made,
  ...over,
})
describe('the Orden Todo shell', () => {
  test('is doors and pure parts, so loading the api draws nothing', async () => {
    expect(Object.keys(await import('../src/api')).sort()).toEqual([
      'REMIND_BEFORE',
      'TodoNav',
      'VIEWS',
      'WIDE',
      'askedOf',
      'backOf',
      'countsOf',
      'dayFor',
      'groupsOf',
      'inView',
      'loadTodoApp',
      'pageOf',
      'pickedTodos',
      'placeOf',
      'planOf',
      'pressesOf',
      'remindWords',
      'sharedWords',
      'widgetOf',
    ])
    expect([VIEWS, WIDE]).toEqual([['today', 'upcoming', 'all'], 600])
  })
  test('goes back one layer at a time: quick add, a settings page, a pushed page, the board, the view, then out', () => {
    const nav = new TodoNav()
    expect([nav.screen, nav.view, nav.deep, nav.back()]).toEqual(['list', 'today', false, false])
    nav.see('upcoming')
    nav.screen = 'board'
    nav.open = 't1'
    nav.sorting = true
    nav.settings = true
    nav.reminders = true
    nav.adding = ''
    const seen: unknown[] = []
    while (nav.deep) {
      seen.push(backOf(nav))
      nav.back()
    }
    expect(seen).toEqual([
      { adding: null },
      { reminders: false },
      { settings: false },
      { sorting: false },
      { open: null },
      { screen: 'list' },
      { view: 'today' },
    ])
    expect(nav.back()).toBe(false)
  })
  test('every page is pushed over the root, and a todo sits beside the list on a wide screen instead', () => {
    const nav = new TodoNav()
    expect(pageOf(nav, false)).toBe(null)
    nav.openTodo('t1')
    expect([pageOf(nav, false), pageOf(nav, true)]).toEqual(['todo', null])
    nav.screen = 'board'
    expect(pageOf(nav, true)).toBe('todo')
    nav.sorting = true
    expect(pageOf(nav, false)).toBe('sorting')
    nav.settings = true
    expect(pageOf(nav, false)).toBe('you')
    nav.openTodo('t2')
    expect([nav.settings, nav.sorting, nav.open, pageOf(nav, false)]).toEqual([false, false, 't2', 'todo'])
  })
  test('quick add closes the open todo, and showing a screen lets go of it', () => {
    const nav = new TodoNav()
    nav.open = 't1'
    nav.add('milk')
    expect([nav.open, nav.adding]).toEqual([null, 'milk'])
    nav.open = 't2'
    nav.show('board')
    expect(nav.open).toBe(null)
  })
})
describe('Today, Upcoming and All', () => {
  const late = todo({ title: 'late', deadline: '2026-11-27' })
  const due = todo({ title: 'due', deadline: TODAY })
  const begun = todo({ title: 'begun', start: '2026-11-20' })
  const later = todo({ title: 'later', start: '2026-11-20', deadline: '2026-12-01' })
  const soon = todo({ title: 'soon', start: '2026-11-29' })
  const undated = todo({ title: 'undated' })
  const finished = todo({ title: 'finished', deadline: TODAY, done: true })
  const all = [late, due, begun, later, soon, undated, finished]
  const titles = (groups: ReturnType<typeof groupsOf>) =>
    groups.map((one) => [one.key, one.late, one.todos.map((two) => two.title)])
  test('Today holds what is due by today and what only has a start by today, with Overdue first', () => {
    expect(
      titles(
        groupsOf(
          all.filter((one) => !one.done),
          'today',
          NOW,
        ),
      ),
    ).toEqual([
      ['late', true, ['late']],
      ['today', false, ['due', 'begun']],
    ])
  })
  test('a deadline today is overdue once its time is past', () => {
    const at = (deadlineTime: string) => todo({ title: deadlineTime, deadline: TODAY, deadlineTime })
    expect(titles(groupsOf([at('11:00'), at('13:00')], 'today', NOW))).toEqual([
      ['late', true, ['11:00']],
      ['today', false, ['13:00']],
    ])
  })
  test('Upcoming is grouped by the day a todo is due, else starts; All holds every one', () => {
    expect(
      titles(
        groupsOf(
          all.filter((one) => !one.done),
          'upcoming',
          NOW,
        ),
      ),
    ).toEqual([
      ['2026-11-29', false, ['soon']],
      ['2026-12-01', false, ['later']],
    ])
    expect(groupsOf(all, 'all', NOW)[0]?.todos).toHaveLength(7)
    expect(groupsOf([], 'all', NOW)).toEqual([])
  })
  test('counts only what is not done', () => {
    expect(countsOf(all, TODAY)).toEqual({ today: 3, upcoming: 2, all: 6 })
  })
  test('keeps a todo just ticked and a label filter, and done ones only when asked', () => {
    const labelled = todo({ labels: ['uni'] })
    const list = [...all, labelled]
    expect(pickedTodos(list, { label: null, done: false, keep: [] })).toHaveLength(7)
    expect(pickedTodos(list, { label: null, done: false, keep: [finished.id] })).toHaveLength(8)
    expect(pickedTodos(list, { label: null, done: true, keep: [] })).toHaveLength(8)
    expect(pickedTodos(list, { label: 'uni', done: false, keep: [] })).toEqual([labelled])
  })
})
describe('what the phone hands the page', () => {
  test('a tile, a widget and a link, read with no trust in their shape', () => {
    expect(askedOf('{"command":"quick-add","open":"","tick":"t1","link":"orden-todo://board"}')).toEqual({
      command: 'quick-add',
      open: '',
      tick: 't1',
      link: 'orden-todo://board',
    })
    expect(askedOf('{"tick":"t1","tickSpace":"2026-11-15","tickOccurrence":"2026-11-16"}').tickOccurrence).toBe(
      '2026-11-16',
    )
    expect(askedOf('{"tick":"t1","tickOccurrence":""}').tickOccurrence).toBe('')
    expect(askedOf('not json')).toEqual({ command: '', open: '', tick: '', link: '' })
    expect(askedOf('{"command":7}').command).toBe('')
    expect(
      ['today', 'upcoming/', 'all', 'board', 'add', 'settings'].map((one) => placeOf(`orden-todo://${one}`)),
    ).toEqual(['today', 'upcoming', 'all', 'board', 'add', null])
    expect(placeOf('orden-track://today')).toBe(null)
  })
  test('shared text becomes the words of a new todo, its subject first and nothing twice', () => {
    expect(sharedWords('{"subject":"Read this","items":[{"text":"https://orden.so  now"}]}')).toBe(
      'Read this https://orden.so now',
    )
    expect(sharedWords('{"subject":"Same","items":[{"text":"Same"}]}')).toBe('Same')
    expect(sharedWords('{"items":[{"name":"a.png"}]}')).toBe('')
    expect(sharedWords('[]')).toBe('')
  })
  test('presses of a reminder name the todo by its id, and the date it reminded of when the system kept it', () => {
    expect(
      pressesOf('[{"act":"done","path":"t1","hash":"2026-11-15"},{"act":"open","path":"t2"},{"act":"done"},7]'),
    ).toEqual([
      { act: 'done', id: 't1', hash: '2026-11-15' },
      { act: 'open', id: 't2', hash: '' },
    ])
    expect(pressesOf('{}')).toEqual([])
  })
})
describe('reminders and the widget', () => {
  const now = new Date(2026, 10, 28, 12).getTime()
  const reminders = (todos: Parameters<typeof planOf>[0], at: number, before: number) =>
    (
      JSON.parse(planOf(todos, at, before)) as {
        reminders: { at: number; title: string; body: string; path: string }[]
      }
    ).reminders
  test('ring at the hour on the day a todo is due, else starts, and never for the past or what is done', () => {
    const tomorrow = todo({ title: 'Dentist', deadline: '2026-11-29' })
    const starts = todo({ title: 'Paint', start: '2026-12-02' })
    const plan = reminders(
      [starts, tomorrow, todo({ deadline: TODAY }), todo({ deadline: '2026-11-30', done: true }), todo()],
      now,
      0,
    )
    expect(plan.map((one) => [one.path, one.title, one.body, new Date(one.at).toString()])).toEqual([
      [tomorrow.id, 'Dentist', 'Due today', new Date(2026, 10, 29, 9).toString()],
      [starts.id, 'Paint', 'Starts today', new Date(2026, 11, 2, 9).toString()],
    ])
  })
  test('ring before that hour as the account says, with the choices the account keeps', () => {
    const plan = reminders([todo({ deadline: '2026-11-29' })], now, 30)
    expect(plan.map((one) => new Date(one.at).toString())).toEqual([new Date(2026, 10, 29, 8, 30).toString()])
    expect(REMIND_BEFORE).toEqual([-1, 0, 5, 15, 30, 60])
    expect(REMIND_BEFORE.map(remindWords)).toEqual(['Off', 'At 9:00', 'At 8:55', 'At 8:45', 'At 8:30', 'At 8:00'])
  })
  test('the widget lists what is left for today, at most five, each ticked by its id and the date it shows', () => {
    const list = Array.from({ length: 7 }, (_, at) => todo({ title: `t${String(at)}`, deadline: TODAY }))
    const read = JSON.parse(widgetOf([...list, todo({ deadline: '2026-12-09' })], TODAY)) as {
      today: { tasks: { text: string; at: string; path: string }[] }
    }
    expect(read.today.tasks).toHaveLength(5)
    expect(read.today.tasks[0]).toEqual({ text: 't0', at: list[0]?.id, space: '', path: list[0]?.id })
    const rent = todo({ title: 'Pay rent', deadline: TODAY, repeat: 'every month' })
    const shown = JSON.parse(widgetOf([rent], TODAY)) as typeof read
    expect(shown.today.tasks[0]).toMatchObject({ at: rent.id, occurrence: TODAY })
  })
})
