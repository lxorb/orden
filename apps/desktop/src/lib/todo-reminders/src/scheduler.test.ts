import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Moments, type Reminder, REMINDERS_MOST, type Todo } from '../../tasks-model/src/api'
import { todoOf } from '../../tasks-model/test/fakes'
import { type Host, QUIET, Scheduler } from './scheduler'

const NINE = new Date(2026, 11, 4, 9, 0).getTime()
const todo = (over: Partial<Todo>) => todoOf({ id: 'tw1', title: 'Water the plants', deadline: '2026-12-04', ...over })
let held: Todo[] | null
let before: number
let system: boolean
let handed: (readonly Reminder[])[]
let shown: string[]
let set: Moments
function made(): Scheduler {
  const host: Host = {
    todos: () => held,
    before: () => before,
    now: () => Date.now(),
    set: () => set,
    keep: (moments) => (set = moments),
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
  set = {}
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})
async function looks(scheduler: Scheduler): Promise<void> {
  scheduler.changed()
  await vi.advanceTimersByTimeAsync(QUIET + 1)
}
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
  test('rings at its time however often the todos change right up to it', async () => {
    vi.setSystemTime(NINE - 1_000)
    const scheduler = made()
    for (let change = 0; change < 10; change += 1) {
      scheduler.changed()
      await vi.advanceTimersByTimeAsync(QUIET / 2)
    }
    await looks(scheduler)
    expect(shown).toEqual(['Water the plants'])
    scheduler.stop()
  })
  test.each([
    ['the system rings', true, false],
    ['the app rings itself', false, false],
    ['the system rings, with the app closed on the way', true, true],
    ['the app rings itself, with the app closed on the way', false, true],
  ])('rings once what a move east puts into the past before it rang, where %s', async (_, by, closed) => {
    system = by
    vi.stubEnv('TZ', 'Europe/Zurich')
    vi.setSystemTime(Date.UTC(2026, 11, 4, 5))
    let scheduler = made()
    await looks(scheduler)
    if (closed) scheduler.stop()
    vi.stubEnv('TZ', 'Asia/Tokyo')
    if (closed) scheduler = made()
    await looks(scheduler)
    expect(shown).toEqual(['Water the plants'])
    await looks(scheduler)
    scheduler.stop()
    scheduler = made()
    await looks(scheduler)
    await vi.advanceTimersByTimeAsync(6 * 3_600_000)
    expect(shown).toEqual(['Water the plants'])
    scheduler.stop()
  })
  test.each([true, false])('rings once what a longer notice puts into the past, not what rang already', async (by) => {
    system = by
    held = [todo({ id: 'rang' }), todo({ title: 'Call the bank', deadlineTime: '09:45' })]
    const scheduler = made()
    await looks(scheduler)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    await looks(scheduler)
    shown = []
    before = 60
    await looks(scheduler)
    await looks(scheduler)
    expect(shown).toEqual(['Call the bank'])
    scheduler.stop()
  })
  test('rings each one a move east puts into the past, more than the system takes at once too', async () => {
    system = true
    vi.stubEnv('TZ', 'Europe/Zurich')
    vi.setSystemTime(Date.UTC(2026, 11, 4, 5))
    const scheduler = made()
    await looks(scheduler)
    held = Array.from({ length: REMINDERS_MOST + 16 }, (_, at) => todo({ id: `t${String(at)}` }))
    await looks(scheduler)
    held.push(todo({ id: 'u' }))
    await looks(scheduler)
    vi.stubEnv('TZ', 'Asia/Tokyo')
    await looks(scheduler)
    expect(shown).toHaveLength(held.length)
    scheduler.stop()
  })
  test('rings nothing at once for a todo made or moved to a moment past, or after a week off', async () => {
    held = [todo({ deadline: '2026-12-06' })]
    const first = made()
    await looks(first)
    held = [todo({ deadline: '2026-12-03' }), todo({ id: 'new', deadline: '2026-12-03' })]
    await looks(first)
    held = [todo({ deadline: '2026-12-05' }), todo({ id: 'other', deadline: '2026-12-08' })]
    await looks(first)
    first.stop()
    vi.setSystemTime(NINE + 7 * 86_400_000)
    const later = made()
    await looks(later)
    expect(shown).toEqual([])
    later.stop()
  })
  test.each([true, false])('rings a todo made just before the machine slept past its time', async (by) => {
    system = by
    held = []
    const scheduler = made()
    await looks(scheduler)
    held = [todo({})]
    scheduler.changed()
    vi.setSystemTime(NINE + 3_600_000)
    await looks(scheduler)
    await vi.advanceTimersByTimeAsync(180_000)
    await looks(scheduler)
    expect(shown).toEqual(['Water the plants'])
    scheduler.stop()
  })
  test('leaves to the system what it was handed and rang while the machine slept', async () => {
    system = true
    const scheduler = made()
    await looks(scheduler)
    before = 60
    vi.setSystemTime(NINE + 3_600_000)
    await looks(scheduler)
    await looks(scheduler)
    expect(shown).toEqual([])
    scheduler.stop()
  })
  test.each([
    ['at home', 'Europe/Zurich', 0],
    ['on the way east', 'Asia/Tokyo', 0],
    ['while the notice was made longer', 'Europe/Zurich', 60],
  ])('rings what came due while the machine slept %s, though the next look comes first', async (_, zone, notice) => {
    vi.stubEnv('TZ', 'Europe/Zurich')
    vi.setSystemTime(Date.UTC(2026, 11, 4, 5))
    const scheduler = made()
    await looks(scheduler)
    vi.stubEnv('TZ', zone)
    before = notice
    vi.setSystemTime(Date.UTC(2026, 11, 4, 9))
    await looks(scheduler)
    expect(shown).toEqual(['Water the plants'])
    await vi.advanceTimersByTimeAsync(180_000)
    expect(shown).toEqual(['Water the plants'])
    scheduler.stop()
  })
  test.each([
    ['closed', true],
    ['open', false],
  ])(
    'what the system rang rings no second time when the zone moves west and then east past it, with the app %s',
    async (_, closed) => {
      system = true
      held = [todo({ deadlineTime: '23:45' })]
      vi.stubEnv('TZ', 'Asia/Tokyo')
      vi.setSystemTime(Date.UTC(2026, 11, 4, 14))
      let scheduler = made()
      await looks(scheduler)
      if (closed) scheduler.stop()
      vi.setSystemTime(Date.UTC(2026, 11, 4, 15))
      if (closed) scheduler = made()
      vi.stubEnv('TZ', 'Africa/Cairo')
      await looks(scheduler)
      vi.stubEnv('TZ', 'Australia/Lord_Howe')
      await looks(scheduler)
      expect(shown).toEqual([])
      scheduler.stop()
    },
  )
})
