import { describe, expect, test } from 'vitest'
import { REMINDERS_MOST, remindersOf, type Todo } from '../../tasks-model/src/api'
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
  (JSON.parse(planOf(todos, NOW, before)) as { reminders: unknown[] }).reminders
describe('the reminders a phone hands its system', () => {
  test('are the very ones the desktop hands its own: the same ids, order and cap, and none when off', () => {
    const many = Array.from({ length: REMINDERS_MOST + 6 }, (_, at) => todo(at))
    for (const before of REMIND_BEFORE) expect(planned(many, before)).toEqual(remindersOf(many, NOW, before))
    expect(planned(many, 15)).toHaveLength(REMINDERS_MOST)
    expect(planned(many, -1)).toEqual([])
  })
})
