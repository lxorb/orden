import { describe, expect, test, vi } from 'vitest'
import { laidOut, REMIND_AT, REMINDERS_MOST } from '../src/api'

type Todo = Parameters<typeof laidOut>[0][number]

const remindersOf = (todos: readonly Todo[], now: number, before: number) => laidOut(todos, now, before, {}).coming
const DAY = '2026-12-04'
const DAWN = new Date(2026, 11, 4, 6, 0).getTime()
const todo = (over: Partial<Todo>): Todo => ({
  id: 'tw1',
  title: 'Water the plants',
  description: '',
  labels: [],
  start: null,
  startTime: null,
  deadline: DAY,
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
describe('the reminders of the account todos', () => {
  test('ring on the todo day, the setting minutes before nine', () => {
    const [one] = remindersOf([todo({})], DAWN, 15)
    expect(one?.at).toBe(new Date(2026, 11, 4, REMIND_AT, -15).getTime())
    expect([one?.title, one?.body, one?.path]).toEqual(['Water the plants', 'Due today', 'tw1'])
    expect(one?.id).toMatch(/^[0-9a-f]{16}$/)
    expect(remindersOf([todo({ deadline: null, start: DAY })], DAWN, 0)[0]?.body).toBe('Starts today')
  })
  test('ring at the time of the deadline, else of the start, as long before it as asked', () => {
    const due = remindersOf([todo({ deadlineTime: '13:00', start: DAY, startTime: '11:00' })], DAWN, 15)
    expect(due.map((one) => one.at)).toEqual([new Date(2026, 11, 4, 12, 45).getTime()])
    expect(due[0]?.body).toMatch(/^Due at (13:00|1:00\sPM)$/)
    const [starts] = remindersOf([todo({ deadline: null, start: DAY, startTime: '13:00' })], DAWN, 0)
    expect(starts?.at).toBe(new Date(2026, 11, 4, 13).getTime())
    expect(starts?.body).toMatch(/^Starts at /)
    const [early] = remindersOf([todo({ deadline: '2026-12-05', deadlineTime: '00:05' })], DAWN, 15)
    expect(early?.at).toBe(new Date(2026, 11, 4, 23, 50).getTime())
  })
  test('ring as long before a time as asked when the clocks change in between', () => {
    vi.stubEnv('TZ', 'Europe/Zurich')
    const [spring] = remindersOf([todo({ deadline: '2026-03-29', deadlineTime: '03:00' })], 0, 30)
    const [autumn] = remindersOf([todo({ deadline: '2026-10-25', deadlineTime: '03:00' })], 0, 30)
    vi.unstubAllEnvs()
    expect([spring?.at, autumn?.at]).toEqual([Date.UTC(2026, 2, 29, 0, 30), Date.UTC(2026, 9, 25, 1, 30)])
  })
  test('leave out done, undated and passed todos, and all of them when reminders are off', () => {
    expect(remindersOf([todo({ done: true }), todo({ deadline: null })], DAWN, 0)).toEqual([])
    expect(remindersOf([todo({})], new Date(2026, 11, 4, 10).getTime(), 0)).toEqual([])
    expect(remindersOf([todo({})], DAWN, -1)).toEqual([])
  })
  test('name a moved day anew, so a todo moved to another day rings again', () => {
    const first = remindersOf([todo({})], DAWN, 0)[0]?.id
    expect(remindersOf([todo({ deadline: '2026-12-05' })], DAWN, 0)[0]?.id).not.toBe(first)
  })
  test('hand the soonest first and no more than the most', () => {
    const many = Array.from({ length: REMINDERS_MOST + 5 }, (_, at) =>
      todo({ id: `t${String(at)}`, deadline: `2026-12-${String(5 + (at % 20)).padStart(2, '0')}` }),
    )
    const plan = remindersOf(many, DAWN, 0)
    expect(plan).toHaveLength(REMINDERS_MOST)
    expect(plan.every((one, at) => at === 0 || (plan[at - 1]?.at ?? 0) <= one.at)).toBe(true)
  })
})
