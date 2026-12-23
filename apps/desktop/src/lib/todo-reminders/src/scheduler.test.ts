import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Reminder, Todo } from '../../tasks-model/src/api'
import { type Host, QUIET, Scheduler } from './scheduler'

const NINE = new Date(2026, 11, 4, 9, 0).getTime()
const todo = (over: Partial<Todo>): Todo => ({
  id: 'tw1',
  title: 'Water the plants',
  description: '',
  labels: [],
  start: null,
  startTime: null,
  deadline: '2026-12-04',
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
let held: Todo[] | null
let before: number
let system: boolean
let handed: (readonly Reminder[])[]
let shown: string[]
function made(): Scheduler {
  const host: Host = {
    todos: () => held,
    before: () => before,
    now: () => Date.now(),
    hand: (plan) => {
      handed.push(plan)
      return Promise.resolve(system)
    },
    show: (one) => shown.push(one.title),
    later: (run, ms) => {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    },
  }
  return new Scheduler(host)
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NINE - 120_000)
  held = [todo({})]
  before = 0
  system = false
  handed = []
  shown = []
})
afterEach(() => vi.useRealTimers())
describe('the scheduler of todo reminders', () => {
  test('rings a todo at its time where the system keeps no schedule, once', async () => {
    const scheduler = made()
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    expect(handed.at(-1)?.map((one) => one.at)).toEqual([NINE])
    await vi.advanceTimersByTimeAsync(119_000)
    expect(shown).toEqual([])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(shown).toEqual(['Water the plants'])
    await vi.advanceTimersByTimeAsync(6 * 3_600_000)
    expect(shown).toEqual(['Water the plants'])
    scheduler.stop()
  })
  test('leaves the ringing to the system, and never withdraws one because its moment came', async () => {
    system = true
    const scheduler = made()
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    vi.setSystemTime(NINE + 1)
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    expect(handed.map((plan) => plan.map((one) => one.at))).toEqual([[NINE]])
    held = [todo({}), todo({ id: 'tw2', deadline: '2026-12-05' })]
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    expect(handed.at(-1)?.map((one) => one.path)).toEqual(['tw1', 'tw2'])
    held = [todo({ done: true })]
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    expect(handed.at(-1)).toEqual([])
    expect(shown).toEqual([])
    scheduler.stop()
  })
  test('hands the plan again when the todos or the setting change, and an empty one when off', async () => {
    system = true
    const scheduler = made()
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    before = 1
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    expect(handed.at(-1)?.map((one) => one.at)).toEqual([NINE - 60_000])
    held = [todo({ deadline: '2026-12-05' })]
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    expect(handed.at(-1)?.map((one) => one.at)).toEqual([new Date(2026, 11, 5, 8, 59).getTime()])
    before = -1
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    expect(handed.at(-1)).toEqual([])
    scheduler.stop()
  })
  test('waits for the todos to open', async () => {
    held = null
    const scheduler = made()
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    expect(handed).toEqual([])
    scheduler.stop()
  })
  test('rings a reminder that came due while the machine slept, though the next look comes first', async () => {
    const scheduler = made()
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET)
    vi.setSystemTime(NINE + 60_000)
    scheduler.changed()
    await vi.advanceTimersByTimeAsync(QUIET + 1)
    expect(shown).toEqual(['Water the plants'])
    await vi.advanceTimersByTimeAsync(180_000)
    expect(shown).toEqual(['Water the plants'])
    scheduler.stop()
  })
})
