import { dayOf, deadlineOf, hasStarted, startOf } from '@orden/markdown/task-dates'
import { writeRemind } from '@orden/markdown/task-line'
import { dateAt, onClock, wallOf } from '../dates'
import { held } from '../plain'
import type { DateValue, DurationValue, Row, TaskRow } from '../types'
import { fieldOf, isDate, isDuration, isLink, isObject, linkTo, Ref, type Scope, type Val } from './runtime'

const DAY = 86_400_000
type Fields<T> = Record<string, (one: T, scope: Scope, row: Row) => Val>
const dateValue = (iso: string | undefined): DateValue | null => (iso ? { kind: 'date', iso } : null)

const FILE: Fields<Row> = {
  ...Object.fromEntries(
    (['name', 'basename', 'path', 'folder', 'ext', 'size', 'space'] as const).map((name) => [
      name,
      ({ file }: Row) => file[name],
    ]),
  ),
  ctime: ({ file }, { context }) => dateAt(wallOf(file.ctime, context.zone)),
  mtime: ({ file }, { context }) => dateAt(wallOf(file.mtime, context.zone)),
  properties: (row) => new Ref('note', row),
  tags: ({ file }) => [...file.tags],
  links: ({ file }) => file.links.map((target) => linkTo(target)),
  embeds: ({ file }) => file.embeds.map((target) => linkTo(target)),
  backlinks: (row, { context }) => (context.backlinks?.(row) ?? []).map((path) => linkTo(path, null, true)),
  file: (row) => new Ref('file', row),
  shared: ({ file }) => file.shared ?? false,
}
const TASK: Fields<TaskRow> = {
  ...Object.fromEntries(
    (
      [
        ...(['text', 'status', 'done', 'cancelled', 'priority', 'indent'] as const),
        ...(['time', 'zone', 'recurrence', 'assignee', 'id', 'parent'] as const),
      ] as const
    ).map((name) => [name, (task: TaskRow) => task[name] ?? null]),
  ),
  ...Object.fromEntries(
    (['due', 'scheduled', 'created', 'completed', 'cancelledOn'] as const).map((name) => [
      name,
      (task: TaskRow) => dateValue(task[name]),
    ]),
  ),
  open: (task) => !task.done && !task.cancelled,
  start: (task) => dateValue(startOf(task, task.dueReads)),
  deadline: (task) => dateValue(deadlineOf(task, task.dueReads)),
  date: (task) => dateValue(dayOf(task, task.dueReads)),
  at: (task) => {
    const day = dateValue(dayOf(task, task.dueReads))
    return day && task.time ? { ...day, time: `${task.time}:00` } : day
  },
  started: (task, { context }) => hasStarted(task, context.today, task.dueReads),
  duration: (task) =>
    task.duration === undefined ? null : { kind: 'duration', ms: task.duration * 60_000, months: 0 },
  remind: (task) => task.remind.map((one) => writeRemind([one])),
  recurring: (task) => task.recurrence !== undefined,
  tags: (task) => [...task.tags],
  mine: ({ assignee }, { context: { me } }) =>
    assignee !== undefined && me !== undefined && personKey(assignee) === personKey(me),
  dependsOn: (task) => [...task.dependsOn],
  section: (task) => task.section.at(-1) ?? null,
  headings: (task) => [...task.section],
  subtask: (task) => task.parent !== undefined,
  line: (_, __, row) => row.anchor?.line ?? null,
  note: (_, __, row) => new Ref('note', row),
}
const personKey = (name: string) => name.trim().normalize('NFC').toLowerCase()

const clockPart = ({ time = '' }: DateValue, at: number) => Number.parseFloat(time.split(':')[at] ?? '') || 0
const DATE: Record<string, (date: DateValue) => number> = {
  year: ({ iso }) => Number(iso.slice(0, 4)),
  month: ({ iso }) => Number(iso.slice(5, 7)),
  day: ({ iso }) => Number(iso.slice(8, 10)),
  hour: (date) => clockPart(date, 0),
  minute: (date) => clockPart(date, 1),
  second: (date) => Math.floor(clockPart(date, 2)),
  millisecond: (date) => Math.round((clockPart(date, 2) % 1) * 1000),
}
const wholeMs = ({ ms, months }: DurationValue) => ms + months * 30 * DAY
const wholly = (size: number) => (span: DurationValue) => Math.trunc(wholeMs(span) / size)
const DURATION: Record<string, (span: DurationValue) => number> = {
  years: ({ ms, months }) => Math.trunc(months / 12 + ms / (365.25 * DAY)),
  months: wholly(30 * DAY),
  weeks: wholly(7 * DAY),
  days: wholly(DAY),
  hours: wholly(3_600_000),
  minutes: wholly(60_000),
  seconds: wholly(1000),
  milliseconds: wholeMs,
}

function refField({ of, row }: Ref, name: string, scope: Scope): Val {
  if (of === 'file') return held(FILE, name)?.(row, scope, row) ?? null
  if (of === 'this' && (name === 'file' || name === 'note')) return new Ref(name, row)
  if (of !== 'task') return fieldOf(row.note, name)
  const field = held(TASK, name)
  return row.task ? (field ? field(row.task, scope, row) : fieldOf(row.task.fields, name)) : null
}
export function member(object: Val, name: string, scope: Scope): Val {
  if (object instanceof Ref) return refField(object, name, scope)
  if (typeof object === 'string' || Array.isArray(object)) return name === 'length' ? object.length : null
  if (isDate(object)) return held(DATE, name)?.(onClock(object, scope.context.zone)) ?? null
  if (isDuration(object)) return held(DURATION, name)?.(object) ?? null
  if (isLink(object)) return name === 'target' || name === 'display' ? (object[name] ?? null) : null
  return isObject(object) ? fieldOf(object, name) : null
}
export function indexed(object: Val, index: Val, scope: Scope): Val {
  if (typeof index === 'string') return member(object, index, scope)
  if (typeof index !== 'number') return null
  if (Array.isArray(object)) return object[index < 0 ? object.length + index : index] ?? null
  return typeof object === 'string' ? object.charAt(index) || null : null
}
