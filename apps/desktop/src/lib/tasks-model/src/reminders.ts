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
export function remindersOf(todos: readonly Todo[], now: number, before: number, most = REMINDERS_MOST): Reminder[] {
  if (before < 0) return []
  return todos
    .flatMap((one) => {
      const day = one.done ? null : occurrenceOf(one)
      if (day === null) return []
      const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
      const due = one.deadline !== null
      const time = due ? one.deadlineTime : one.startTime
      const [hour = REMIND_AT, minute = 0] = time?.split(':').map(Number) ?? []
      const moment = new Date(year, month - 1, date, hour, minute)
      const at = moment.getTime() - before * 60_000
      if (!(at > now)) return []
      const when = time === null ? 'today' : `at ${localDate(moment, { hour: 'numeric', minute: '2-digit' })}`
      const body = `${due ? 'Due' : 'Starts'} ${when}`
      const key = `${one.id} ${day} ${time ?? ''}`
      return [{ id: idOf(one.id, at), key, at, title: one.title, body, space: '', path: one.id, hash: day, line: 0 }]
    })
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
    .slice(0, most)
}
export type Moments = Readonly<Record<string, number>>
export interface LaidOut {
  coming: Reminder[]
  due: Reminder[]
  late: Reminder[]
  set: Moments
}
export function laidOut(todos: readonly Todo[], now: number, before: number, set: Moments): LaidOut {
  const ahead = Object.entries(set).filter(([, at]) => at > now)
  const still = new Set(ahead.map(([key]) => key))
  const coming = remindersOf(todos, now, before)
  const due = remindersOf(todos, now - LATE, before, Infinity).filter((one) => one.at <= now)
  const late = due.filter((one) => still.has(one.key))
  const laid = [...late, ...coming].map((one) => [one.key, one.at] as const)
  return { coming, due, late, set: Object.fromEntries([...ahead, ...laid]) }
}
const SET = 'orden:todo-reminders-set'
export function setMoments(): Moments {
  const storage = portOf('sync.storage')
  return ((storage.ok ? storage.value.json(SET) : null) ?? {}) as Moments
}
export function keepMoments(set: Moments): void {
  const storage = portOf('sync.storage')
  if (storage.ok) storage.value.keepJson(SET, set)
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
