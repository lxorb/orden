import { addDays, dayNumber, type Row, type Value, isDate } from '@orden/bases'
import { dayIn } from './values'

export type Scale = 'day' | 'week' | 'month' | 'quarter'
export const SCALES: readonly Scale[] = ['day', 'week', 'month', 'quarter']
export const DAY_WIDTH: Record<Scale, number> = { day: 36, week: 14, month: 4.5, quarter: 1.6 }
export interface Bar {
  row: Row
  start: string
  end: string
  from: string
  to: string
  fromTime: string
  toTime: string
  fromShift: number
  toShift: number
}
const shiftIn = (value: Value, day: string | null): number =>
  isDate(value) && day !== null ? dayNumber(value.iso) - dayNumber(day) : 0
function timeIn(value: Value): string {
  if (typeof value === 'string') return value.slice(10)
  if (!isDate(value) || !value.time) return ''
  const zone = value.zone === 'UTC' ? 'Z' : (value.zone ?? '')
  return `T${value.time.replace(/^(\d{2}:\d{2}):00$/, '$1')}${zone}`
}
export function barOf(
  row: Row,
  dates: { start?: string | undefined; end?: string | undefined },
  read: (row: Row, property: string) => Value,
): Bar | null {
  const fromProperty = dates.start ?? 'file.ctime'
  const startValue = read(row, fromProperty)
  const start = dayIn(startValue)
  if (start === null) return null
  const toProperty = dates.end ?? fromProperty
  const endValue = read(row, toProperty)
  const endRead = dayIn(endValue)
  const end = endRead !== null && endRead >= start ? endRead : start
  return {
    row,
    start,
    end,
    from: fromProperty,
    to: toProperty,
    fromTime: timeIn(startValue),
    toTime: endRead === null ? '' : timeIn(endValue),
    fromShift: shiftIn(startValue, start),
    toShift: endRead === null ? 0 : shiftIn(endValue, endRead),
  }
}
const FURTHEST = 3650
export function spanOf(bars: readonly Bar[], today: string): { first: string; last: string } {
  const starts = bars.map((bar) => bar.start).sort()
  const middle = starts[Math.floor(starts.length / 2)] ?? today
  const earliest = addDays(middle, -FURTHEST)
  const latest = addDays(middle, FURTHEST)
  const around = today >= earliest && today <= latest ? today : middle
  let first = addDays(around, -7)
  let last = addDays(around, 28)
  for (const bar of bars) {
    if (bar.start < first && bar.start >= earliest) first = addDays(bar.start, -3)
    if (bar.end > last && bar.end <= latest) last = addDays(bar.end, 7)
  }
  return { first, last }
}
export function drawnOf(bar: Bar, span: { first: string; last: string }): { start: string; end: string; far: boolean } {
  const start = bar.start < span.first ? span.first : bar.start > span.last ? span.last : bar.start
  const end = bar.end > span.last ? span.last : bar.end < span.first ? span.first : bar.end
  return { start, end, far: start !== bar.start || end !== bar.end }
}
export const daysBetween = (from: string, to: string): number => dayNumber(to) - dayNumber(from)
export function dragged(bar: Bar, part: 'move' | 'start' | 'end', days: number): Record<string, string> {
  if (!days) return {}
  const { fromTime, toTime, fromShift, toShift } = bar
  const from = (day: string) => `${addDays(day, fromShift)}${fromTime}`
  const to = (day: string) => `${addDays(day, toShift)}${toTime}`
  if (part === 'move') {
    const out: Record<string, string> = { [bar.from]: from(addDays(bar.start, days)) }
    if (bar.to !== bar.from) out[bar.to] = to(addDays(bar.end, days))
    return out
  }
  if (bar.from === bar.to) return {}
  if (part === 'start') {
    const start = addDays(bar.start, days)
    return { [bar.from]: from(start > bar.end ? bar.end : start) }
  }
  const end = addDays(bar.end, days)
  return { [bar.to]: to(end < bar.start ? bar.start : end) }
}
