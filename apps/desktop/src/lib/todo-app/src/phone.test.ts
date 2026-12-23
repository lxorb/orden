import { describe, expect, test, vi } from 'vitest'
import { laidOut, REMINDERS_MOST, remindersOf, type Todo } from '../../tasks-model/src/api'
import { planOf, REMIND_BEFORE } from './phone'

const NOW = new Date(2026, 10, 28, 12).getTime()
const todo = (at: number): Todo => ({
  id: `t${String(at)}`,
  title: `n${String(at)}`,
  description: '',
  labels: [],
  start: null,
  startTime: null,
  deadline: `2026-12-${String(31 - (at % 28)).padStart(2, '0')}`,
  deadlineTime: null,
  priority: 0,
  done: false,
  doneAt: null,
  subtasks: [],
  repeat: null,
  order: at,
  created: at,
})
const planned = (todos: readonly Todo[], before: number) =>
  (JSON.parse(planOf(laidOut(todos, NOW, before, {}))) as { reminders: unknown[] }).reminders
describe('the reminders a phone hands its system', () => {
  test('are the very ones the desktop hands its own: the same ids, order and cap, and none when off', () => {
    const many = Array.from({ length: REMINDERS_MOST + 6 }, (_, at) => todo(at))
    for (const before of REMIND_BEFORE) expect(planned(many, before)).toEqual(remindersOf(many, NOW, before))
    expect(planned(many, 15)).toHaveLength(REMINDERS_MOST)
    expect(planned(many, -1)).toEqual([])
  })
  test('go with what the todos still ask for, the same in any time zone and for any notice, so a snoozed one stays', () => {
    const asked = (one: Todo, before = 0) =>
      (JSON.parse(planOf(laidOut([one], NOW, before, {}))) as { asked: string[] }).asked
    const rang = { ...todo(1), deadline: '2026-11-28', deadlineTime: '10:00' }
    const key = 't1 2026-11-28 10:00'
    expect(asked(rang)).toEqual([key, 't1 2026-11-28'])
    for (const zone of ['America/New_York', 'Asia/Tokyo']) {
      vi.stubEnv('TZ', zone)
      expect(asked(rang)).toContain(key)
      expect(asked(rang, 60)).toContain(key)
      const { due, coming } = laidOut([rang], NOW, 0, {})
      expect([...due, ...coming].map((one) => one.body)).toEqual([expect.stringMatching(/^Due at 10:00/)])
    }
    vi.unstubAllEnvs()
    expect(asked(rang, -1)).toEqual([])
    expect(asked({ ...rang, done: true })).toEqual([])
    expect(asked({ ...rang, deadline: '2026-11-20' })).toEqual([])
    expect(asked({ ...rang, deadlineTime: '11:00' })).not.toContain(key)
  })
  test('say what is true when they are shown: today on the day, after it overdue or the day itself', () => {
    const said = (one: Todo, now: number) =>
      laidOut([one], now, 0, { [`t1 2026-11-28 ${one.deadlineTime ?? ''}`]: Infinity }).late.map(({ body }) => body)
    const due = { ...todo(1), deadline: '2026-11-28' }
    const lastMinute = new Date(2026, 10, 28, 23, 59).getTime()
    const midnight = lastMinute + 60_000
    expect([said(due, lastMinute), said(due, midnight)]).toEqual([['Due today'], ['Overdue']])
    const starts = { ...due, deadline: null, start: '2026-11-28' }
    expect([said(starts, lastMinute), said(starts, midnight)]).toEqual([
      ['Starts today'],
      [expect.stringMatching(/^(28 Nov|Nov 28)$/)],
    ])
    expect(said({ ...due, deadlineTime: '10:00' }, midnight)).toEqual(['Overdue'])
  })
})
