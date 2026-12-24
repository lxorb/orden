import { addDays, dayNumber } from '@orden/markdown/days'
import type { TimeRange } from '@orden/contracts'
import { instantAt, localDate } from '../../../platform/src/api'
import { firstDay, stepped } from '../days'

type Custom = Extract<TimeRange, { kind: 'custom' }>
const earlier = (one: string, other: string): string => (one < other ? one : other)
export function withinRange(range: Custom, moved: 'from' | 'to', today: string): Custom {
  const from = earlier(range.from, today)
  const to = earlier(range.to, today)
  if (from <= to) return { kind: 'custom', from, to }
  return moved === 'from' ? { kind: 'custom', from, to: from } : { kind: 'custom', from: to, to }
}
export function daysIn(range: TimeRange, today: string): [first: string, last: string] {
  if (range.kind === 'custom') return [range.from, range.to]
  const first = firstDay(range.kind, range.at ?? today)
  return [first, addDays(stepped(range.kind, first, 1), -1)]
}
export function spanOf(range: TimeRange, today: string): [number, number] {
  const [first, last] = daysIn(range, today)
  return [instantAt(first), instantAt(addDays(last, 1))]
}
export function holdsToday(range: TimeRange, today: string): boolean {
  const [first, last] = daysIn(range, today)
  return first <= today && today <= last
}
export function shifted(range: Custom, by: number): Custom {
  const days = by * (dayNumber(range.to) - dayNumber(range.from) + 1)
  return { kind: 'custom', from: addDays(range.from, days), to: addDays(range.to, days) }
}
function rangeAt(kind: Exclude<TimeRange['kind'], 'custom'>, at: string, today: string): TimeRange {
  return { kind, at: holdsToday({ kind, at }, today) ? null : at }
}
export function steppedRange(range: TimeRange, by: -1 | 1, today: string): TimeRange {
  if (range.kind === 'custom') {
    const next = shifted(range, by)
    const over = Math.max(0, dayNumber(next.to) - dayNumber(today))
    return { kind: 'custom', from: addDays(next.from, -over), to: addDays(next.to, -over) }
  }
  const from = stepped(range.kind, daysIn(range, today)[0], by)
  return from > today ? range : rangeAt(range.kind, from, today)
}
export function rangeOf(kind: TimeRange['kind'], range: TimeRange, today: string): TimeRange {
  if (kind === range.kind) return range
  if (kind !== 'custom') return rangeAt(kind, range.kind === 'custom' ? range.to : (range.at ?? today), today)
  const to = earlier(daysIn(range, today)[1], today)
  return { kind, from: addDays(to, -6), to }
}
export const dayWords = (day: string, options: Intl.DateTimeFormatOptions): string => localDate(instantAt(day), options)
export const shortDay = (day: string): string => dayWords(day, { day: 'numeric', month: 'short' })
export function titleOf(range: TimeRange, today: string): string {
  const [first, last] = daysIn(range, today)
  if (range.kind === 'day') {
    if (first === today) return 'Today'
    if (first === addDays(today, -1)) return 'Yesterday'
    return dayWords(first, { weekday: 'short', day: 'numeric', month: 'short' })
  }
  if (range.kind === 'month') return dayWords(first, { month: 'long', year: 'numeric' })
  if (range.kind === 'year') return dayWords(first, { year: 'numeric' })
  return last === first ? shortDay(first) : `${shortDay(first)} to ${shortDay(last)}`
}
