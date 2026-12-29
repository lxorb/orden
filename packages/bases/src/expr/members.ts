import { dateAt, onClock, wallOf } from '../dates'
import { held } from '../plain'
import type { DateValue, DurationValue, Row } from '../types'
import { fieldOf, isDate, isDuration, isLink, isObject, linkTo, Ref, type Scope, type Val } from './runtime'

const DAY = 86_400_000
type Fields<T> = Record<string, (one: T, scope: Scope, row: Row) => Val>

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
  return fieldOf(row.note, name)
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
