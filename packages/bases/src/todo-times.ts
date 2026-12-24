import { civil } from '@orden/markdown/days'

const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/
export const isClock = (value: unknown): value is string => typeof value === 'string' && CLOCK.test(value)
export const isDay = (value: unknown): value is string => typeof value === 'string' && civil(value) !== null
export interface TodoTimes {
  readonly start: string | null
  readonly startTime: string | null
  readonly deadline: string | null
  readonly deadlineTime: string | null
}
const DAYS = [
  ['start', 'startTime'],
  ['deadline', 'deadlineTime'],
] as const
type Held = Readonly<Record<string, unknown>>
const timeOf = (day: string | null, time: unknown): string | null => (day !== null && isClock(time) ? time : null)
export function todoTimes(held: Held): TodoTimes {
  const start = isDay(held.start) ? held.start : null
  const deadline = isDay(held.deadline) ? held.deadline : null
  return {
    start,
    startTime: timeOf(start, held.startTime),
    deadline,
    deadlineTime: timeOf(deadline, held.deadlineTime),
  }
}
export function timesWith<T extends Partial<TodoTimes>>(patch: T, was: TodoTimes): T {
  const off: Partial<Record<'startTime' | 'deadlineTime', null>> = {}
  for (const [day, time] of DAYS) {
    const next = patch[day]
    const begins = was[day] === null && patch[time] === undefined
    if (next === null || (next !== undefined && begins)) off[time] = null
  }
  return { ...patch, ...off }
}
const NO_TIMES: TodoTimes = { start: null, startTime: null, deadline: null, deadlineTime: null }
export const timeWithoutDay = (
  patch: Partial<TodoTimes>,
  was: TodoTimes = NO_TIMES,
): 'startTime' | 'deadlineTime' | null =>
  DAYS.find(([day, time]) => patch[time] != null && (patch[day] === undefined ? was[day] : patch[day]) === null)?.[1] ??
  null
export const dueMoment = (todo: Pick<TodoTimes, 'deadline' | 'deadlineTime'>): string | null =>
  todo.deadline === null ? null : `${todo.deadline}T${todo.deadlineTime ?? '24:00'}`
export const isOverdue = (todo: Pick<TodoTimes, 'deadline' | 'deadlineTime'>, now: string): boolean => {
  const due = dueMoment(todo)
  return due !== null && due < now
}
export const hasBegun = (todo: Pick<TodoTimes, 'start' | 'startTime'>, now: string): boolean =>
  todo.start === null || `${todo.start}T${todo.startTime ?? '00:00'}` <= now
