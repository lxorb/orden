import { portOf } from '@orden/contracts'
import { localDate } from '../../platform/src/api'
import { occurrenceOf, type Todo } from './todo'

export const REMIND_AT = 9
export const REMINDERS_MOST = 64
const LATE = 7 * 86_400_000
export interface Reminder {
  id: string
  key: string
  at: number
  title: string
  body: string
  until: number
  after: string
  space: string
  path: string
  hash: string
  line: number
}
function idOf(todo: string, at: number): string {
  let value = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(`${todo}@${String(at)}`)) {
    value ^= BigInt(byte)
    value = (value * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return value.toString(16).padStart(16, '0')
}
interface Moment {
  key: string
  todo: Todo
  day: string
  time: string | null
  written: Date
  at: number
}
function momentsOf(todos: readonly Todo[], after: number, before: number): Moment[] {
  if (before < 0) return []
  return todos
    .flatMap((todo) => {
      const day = todo.done ? null : occurrenceOf(todo)
      if (day === null) return []
      const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
      const time = todo.deadline === null ? todo.startTime : todo.deadlineTime
      const [hour = REMIND_AT, minute = 0] = time?.split(':').map(Number) ?? []
      const written = new Date(year, month - 1, date, hour, minute)
      const at = written.getTime() - before * 60_000
      return at > after ? [{ key: `${todo.id} ${day} ${time ?? ''}`, todo, day, time, written, at }] : []
    })
    .sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1))
}
function reminderOf({ key, todo: { id, title, deadline }, day, time, written, at }: Moment): Reminder {
  const when = time === null ? 'today' : `at ${localDate(written, { hour: 'numeric', minute: '2-digit' })}`
  const body = `${deadline === null ? 'Starts' : 'Due'} ${when}`
  const until = new Date(written.getFullYear(), written.getMonth(), written.getDate() + 1).getTime()
  const after = deadline === null ? localDate(written, { day: 'numeric', month: 'short' }) : 'Overdue'
  return { id: idOf(id, at), key, at, title, body, until, after, space: '', path: id, hash: day, line: 0 }
}
const soonest = (moments: readonly Moment[]) => moments.slice(0, REMINDERS_MOST).map(reminderOf)
export const remindersOf = (todos: readonly Todo[], now: number, before: number): Reminder[] =>
  soonest(momentsOf(todos, now, before))
export type Moments = Readonly<Record<string, number>>
export interface LaidOut {
  coming: Reminder[]
  due: Reminder[]
  late: Reminder[]
  asked: string[]
  set: Moments
}
export function laidOut(
  todos: readonly Todo[],
  now: number,
  before: number,
  set: Moments,
  mark: number = now,
): LaidOut {
  const moments = momentsOf(todos, now - LATE, before)
  const coming = moments.filter((one) => one.at > now)
  const due = moments.filter((one) => one.at <= now).map(reminderOf)
  const late = due.filter((one) => Math.max(one.at, set[one.key] ?? 0) > mark)
  const ahead = Object.entries(set).filter(([, at]) => at > now)
  const laid = [...late, ...coming].map((one) => [one.key, one.at] as const)
  return {
    coming: soonest(coming),
    due,
    late: late.map((one) => ({ ...one, body: now < one.until ? one.body : one.after })),
    asked: moments.map((one) => one.key),
    set: Object.fromEntries([...ahead, ...laid]),
  }
}
const SET = 'orden:todo-reminders-set'
export function setMoments(): Moments {
  const storage = portOf('sync.storage')
  return ((storage.ok ? storage.value.json(SET) : null) ?? {}) as Moments
}
export function keepMoments(set: Moments): void {
  const storage = portOf('sync.storage')
  if (storage.ok && JSON.stringify(setMoments()) !== JSON.stringify(set)) storage.value.keepJson(SET, set)
}
export function samePlan(a: readonly Reminder[], b: readonly Reminder[]): boolean {
  return (
    a.length === b.length &&
    a.every((one, at) => {
      const other = b[at]
      return one.id === other?.id && one.at === other.at && one.title === other.title && one.body === other.body
    })
  )
}
