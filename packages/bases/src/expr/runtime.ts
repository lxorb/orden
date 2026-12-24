import { addMonths, dayNumber } from '@orden/markdown/days'
import { dateAt, msOf, readDate, wallMs } from '../dates'
import { BasesError } from '../errors'
import { held } from '../plain'
import { spend, spendText } from './pattern'
import type { Context, DateValue, DurationValue, LinkValue, RenderedValue, Row, Value, ValueRecord } from '../types'

export class Ref {
  constructor(
    readonly of: 'file' | 'this' | 'note' | 'task',
    readonly row: Row,
  ) {}
}
export class Rendered {
  constructor(readonly value: RenderedValue) {}
}
export type Val = Value | Ref | Rendered | RegExp | Val[]
export interface Scope {
  row: Row | null
  context: Context
  locals: Record<string, Val> | null
  formula: (name: string, row: Row) => Val
}
export const fileRow = (value: Val): Row | null =>
  value instanceof Ref && (value.of === 'file' || value.of === 'this') ? value.row : null
function isRecordLike(value: Val | undefined): value is ValueRecord {
  if (value === null || typeof value !== 'object') return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
export const isDate = (value: Val | undefined): value is DateValue =>
  isRecordLike(value) && value.kind === 'date' && typeof value.iso === 'string'
export const isDuration = (value: Val | undefined): value is DurationValue =>
  isRecordLike(value) && value.kind === 'duration' && typeof value.ms === 'number'
export const isLink = (value: Val | undefined): value is LinkValue =>
  isRecordLike(value) && value.kind === 'link' && typeof value.target === 'string'
export function kindOf(value: Val) {
  if (value === null) return 'null'
  if (typeof value !== 'object') return typeof value as 'string' | 'number' | 'boolean'
  if (Array.isArray(value)) return 'list'
  if (value instanceof RegExp) return 'regexp'
  if (value instanceof Rendered) return value.value.kind
  if (value instanceof Ref) return fileRow(value) ? 'file' : 'object'
  return isDate(value) ? 'date' : isDuration(value) ? 'duration' : isLink(value) ? 'link' : 'object'
}
export const isObject = (value: Val): value is ValueRecord => isRecordLike(value) && kindOf(value) === 'object'
export const fieldOf = (object: ValueRecord, name: string): Val => held(object, name) ?? null
export const linkTo = (target: string, display: Val = null, exact = false): LinkValue => ({
  kind: 'link',
  target,
  ...(display !== null && { display: text(display) }),
  ...(exact && { exact }),
})
export const nowOf = ({ now, today }: Context): DateValue => readDate(now) ?? { kind: 'date', iso: today }

const linkPath = (link: LinkValue, from: Row, { resolve }: Context): string | null =>
  link.exact ? link.target : (resolve?.(link.target, from) ?? null)
export function fileOf(value: Val, { row, context }: Scope): Row | null {
  const own = fileRow(value)
  const link = typeof value === 'string' ? { kind: 'link' as const, target: value } : value
  const from = row ?? context.this
  if (own || !from || !isLink(link)) return own
  const path = linkPath(link, from, context)
  return path ? (context.row?.(path, from.root) ?? null) : null
}
export const plainTarget = (target: string): string =>
  target
    .replace(/^!?\[\[|\]\]$/g, '')
    .replace(/[|#].*$/, '')
    .replace(/\.md$/i, '')
    .trim()
    .toLowerCase()
export function pointsAt(target: string, path: string, from: Row | null, context: Context): boolean {
  const resolved = from && context.resolve?.(target, from)
  if (resolved) return resolved === path
  const wanted = plainTarget(target)
  const have = plainTarget(path)
  return wanted === have || (!wanted.includes('/') && have.slice(have.lastIndexOf('/') + 1) === wanted)
}

export function truthy(value: Val): boolean {
  if (Array.isArray(value)) return value.length > 0
  return value !== null && value !== false && value !== 0 && value !== '' && !Number.isNaN(value)
}
export function equal(a: Val, b: Val, scope: Scope): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  if (typeof a === 'string' && typeof b === 'string') spendText(a.length)
  const [fileA, fileB] = [fileRow(a), fileRow(b)]
  if (fileA && fileB) return fileA.path === fileB.path
  if (fileB) return equal(b, a, scope)
  if (fileA) {
    if (isLink(b) && b.exact) return b.target === fileA.path
    const target = isLink(b) ? b.target : b
    return typeof target === 'string' && pointsAt(target, fileA.path, scope.row, scope.context)
  }
  if (isLink(a) || isLink(b)) {
    if (isLink(a) && isLink(b)) {
      if (a.exact && b.exact) return a.target === b.target
      const pathA = scope.row && linkPath(a, scope.row, scope.context)
      const pathB = scope.row && linkPath(b, scope.row, scope.context)
      if (pathA !== null && pathB !== null) return pathA === pathB
    }
    const [left, right] = [isLink(a) ? a.target : a, isLink(b) ? b.target : b]
    return typeof left === 'string' && typeof right === 'string' && plainTarget(left) === plainTarget(right)
  }
  if (isDate(a) || isDate(b)) {
    const [dayA, dayB] = [asDate(a), asDate(b)]
    return dayA !== null && dayB !== null && msOf(dayA, scope.context.zone) === msOf(dayB, scope.context.zone)
  }
  if (isDuration(a) && isDuration(b)) return a.ms === b.ms && a.months === b.months
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    spend(a.length)
    return a.every((one, at) => equal(one, b[at] ?? null, scope))
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a)
    spend(keys.length)
    return keys.length === Object.keys(b).length && keys.every((key) => equal(fieldOf(a, key), fieldOf(b, key), scope))
  }
  return a instanceof RegExp && b instanceof RegExp && String(a) === String(b)
}
export function asDate(value: Val): DateValue | null {
  if (isDate(value)) return value
  return typeof value === 'string' ? readDate(value) : null
}
export function compare(a: Val, b: Val, zone?: string): number | null {
  if (a === null || b === null) return null
  if (isDate(a) || isDate(b)) {
    const moment = (value: Val) => {
      if (typeof value === 'number') return value
      const date = asDate(value)
      return date && msOf(date, zone)
    }
    return difference(moment(a), moment(b))
  }
  if (isDuration(a) || isDuration(b)) return difference(durationMs(a), durationMs(b))
  if (typeof a === 'string' && typeof b === 'string') {
    spendText(a.length)
    return a < b ? -1 : a > b ? 1 : 0
  }
  if (isLink(a) && isLink(b)) return compare(text(a), text(b))
  const same = typeof a === typeof b && (typeof a === 'number' || typeof a === 'boolean')
  return same ? Number(a) - Number(b) : null
}
const difference = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b)
function durationMs(value: Val): number | null {
  if (typeof value === 'number') return value
  return isDuration(value) ? value.ms + value.months * 30 * 86_400_000 : null
}
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const RANKS: Partial<Record<ReturnType<typeof kindOf>, number>> = {
  boolean: 0,
  number: 1,
  date: 2,
  duration: 3,
  string: 4,
  link: 4,
}
export function sortCompare(a: Val, b: Val, zone?: string): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
  const [rankA, rankB] = [RANKS[kindOf(a)] ?? 5, RANKS[kindOf(b)] ?? 5]
  if (rankA !== rankB) return rankA - rankB
  if (rankA < 4) return compare(a, b, zone) ?? 0
  const [left, right] = [text(a), text(b)]
  spendText(left.length + right.length)
  return collator.compare(left, right)
}
export const sorted = (values: readonly Val[], zone?: string): Val[] =>
  [...values].sort((a, b) => sortCompare(a, b, zone))
export function extreme(which: 'min' | 'max', values: readonly Val[], zone?: string): Val {
  const inOrder = sorted(
    values.filter((one) => one !== null),
    zone,
  )
  return inOrder.at(which === 'min' ? 0 : -1) ?? null
}

const DEEPEST_VALUE = 64
export function weigh(value: Val, depth = 0): void {
  if (typeof value === 'string') spendText(value.length)
  if (!Array.isArray(value) && !isRecordLike(value)) return
  if (depth > DEEPEST_VALUE) spend(Number.POSITIVE_INFINITY)
  const inside = Object.values(value)
  spend(inside.length)
  for (const one of inside) weigh(one, depth + 1)
}
export function textsOf(list: readonly Val[]): string[] {
  spend(list.length)
  return list.map((one) => {
    const words = text(one)
    spendText(words.length)
    return words
  })
}
export function text(value: Val): string {
  if (value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number')
    return Number.isInteger(value) ? String(value) : String(Math.round(value * 1e10) / 1e10)
  if (typeof value === 'boolean' || value instanceof RegExp) return String(value)
  if (Array.isArray(value)) return textsOf(value).join(', ')
  if (value instanceof Ref) return fileRow(value)?.file.path ?? ''
  if (value instanceof Rendered) {
    const shown = value.value
    return shown.kind === 'image' ? shown.src : shown.kind === 'icon' ? shown.name : shown.html
  }
  if (isDate(value)) return value.time ? `${value.iso} ${value.time}${value.zone ?? ''}` : value.iso
  if (isDuration(value)) return durationText(value)
  if (isLink(value)) return value.display ?? value.target
  weigh(value)
  return JSON.stringify(value)
}
export function settled(value: Val): Value {
  if (Array.isArray(value)) {
    spend(value.length)
    return value.map(settled)
  }
  if (value instanceof RegExp) return String(value)
  if (value instanceof Rendered) return value.value
  if (!(value instanceof Ref)) return value
  if (value.of === 'note') return value.row.note
  if (value.of === 'task') return value.row.task ? { text: value.row.task.text } : null
  return { kind: 'link', target: value.row.path, exact: true }
}

const UNITS = new Map(
  (
    [
      ['y year years', 0, 12],
      ['M month months', 0, 1],
      ['w week weeks', 604_800_000, 0],
      ['d day days', 86_400_000, 0],
      ['h hour hours', 3_600_000, 0],
      ['m minute minutes', 60_000, 0],
      ['s second seconds', 1000, 0],
      ['ms', 1, 0],
    ] as const
  ).flatMap(([names, ms, months]) => names.split(' ').map((name) => [name, { ms, months }] as const)),
)
function durationText({ ms, months }: DurationValue): string {
  const parts: string[] = []
  if (months) parts.push(months % 12 === 0 ? `${months / 12}y` : `${months}M`)
  let rest = Math.abs(ms)
  for (const unit of ['d', 'h', 'm', 's']) {
    const size = UNITS.get(unit)?.ms ?? 1
    const count = Math.floor(rest / size)
    if (count) parts.push(`${ms < 0 ? '-' : ''}${count}${unit}`)
    rest -= count * size
  }
  return parts.join(' ') || '0s'
}
export function readDuration(written: string): DurationValue | null {
  const [, minus, body = ''] = /^(?:(-)|\+)?\s*(.+)$/s.exec(written.trim()) ?? []
  const part = /(\d+(?:\.\d+)?)\s*([a-zA-Z]+)\s*,?\s*/y
  const out = { ms: 0, months: 0 }
  while (part.lastIndex < body.length) {
    const [, count, word = ''] = part.exec(body) ?? []
    const unit = UNITS.get(word) ?? (word.length > 1 ? UNITS.get(word.toLowerCase()) : undefined)
    if (!unit) return null
    out.ms += Number(count) * unit.ms
    out.months += Number(count) * unit.months
  }
  return body ? scaled(out, minus ? -1 : 1) : null
}
const scaled = ({ ms, months }: Pick<DurationValue, 'ms' | 'months'>, by: number): DurationValue => ({
  kind: 'duration',
  ms: ms * by,
  months: months * by,
})
function asDuration(value: Val): DurationValue | null {
  if (isDuration(value)) return value
  return typeof value === 'string' ? readDuration(value) : null
}
export function signed(value: Val, sign: 1 | -1): Val {
  if (typeof value === 'number') return sign * value
  if (isDuration(value)) return scaled(value, sign)
  if (value === null) return null
  throw new BasesError(`Cannot negate ${typeof value}`)
}
function shifted(date: DateValue, { ms, months }: DurationValue): DateValue {
  const moved = months ? { ...date, iso: addMonths(date.iso, months) } : date
  if (ms === 0) return moved
  if (!date.time && ms % 86_400_000 === 0) return dateAt(dayNumber(moved.iso) * 86_400_000 + ms, true)
  const result = dateAt(wallMs(moved) + ms)
  return date.zone ? { ...result, zone: date.zone } : result
}
export function add(a: Val, b: Val): Val {
  if (typeof a === 'number' && typeof b === 'number') return a + b
  const by = isDate(a) ? asDuration(b) : isDuration(a) ? a : null
  if (by && isDate(a)) return shifted(a, by)
  if (by && isDate(b)) return shifted(b, by)
  if (by && isDuration(b)) return { kind: 'duration', ms: by.ms + b.ms, months: by.months + b.months }
  if (typeof a === 'string' || typeof b === 'string') {
    const [left, right] = [text(a), text(b)]
    spendText(left.length + right.length)
    return left + right
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    spend(a.length + b.length)
    return [...a, ...b]
  }
  if (a === null || b === null) return null
  throw new BasesError(`Cannot add ${kindOf(b)} to ${kindOf(a)}`)
}
export function subtract(a: Val, b: Val, zone?: string): Val {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (isDate(a)) {
    const other = asDate(b)
    if (other) return { kind: 'duration', ms: msOf(a, zone) - msOf(other, zone), months: 0 }
    const by = asDuration(b)
    if (by) return shifted(a, scaled(by, -1))
    if (typeof b === 'number') return dateAt(msOf(a, zone) - b)
  }
  if (isDuration(a) && isDuration(b)) return add(a, scaled(b, -1))
  if (a === null || b === null) return null
  throw new BasesError(`Cannot subtract ${kindOf(b)} from ${kindOf(a)}`)
}
export function arithmetic(op: '*' | '/' | '%', a: Val, b: Val): Val {
  if (a === null || b === null) return null
  if (typeof a === 'number' && typeof b === 'number') return op === '*' ? a * b : op === '/' ? a / b : a % b
  if (isDuration(a) && typeof b === 'number' && op !== '%') {
    const { ms, months } = scaled(a, op === '*' ? b : 1 / b)
    return { kind: 'duration', ms, months: Math.round(months) }
  }
  if (isDuration(a) && isDuration(b) && op === '/') return (durationMs(a) ?? 0) / (durationMs(b) ?? 1)
  throw new BasesError(`Cannot use ${op} on ${kindOf(a)} and ${kindOf(b)}`)
}
