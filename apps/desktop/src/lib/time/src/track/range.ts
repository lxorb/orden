import type { TimeRange } from '@orden/contracts'
import { dayOf, localDate, midnightOf } from '../../../platform/src/api'
import { daysAfter, endOf, startOf, stepped } from '../days'

export type StatsRange = TimeRange
type Custom = Extract<TimeRange, { kind: 'custom' }>
export const dayIso = (day: number): string => dayOf(day)
export function isoDay(iso: string): number | null {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!found) return null
  const at = new Date(Number(found[1]), Number(found[2]) - 1, Number(found[3]))
  return Number.isNaN(at.getTime()) ? null : midnightOf(at.getTime())
}
export function withinRange(range: Custom, moved: 'from' | 'to', today: number): Custom {
  const from = Math.min(range.from, today)
  const to = Math.min(range.to, today)
  if (from <= to) return { kind: 'custom', from, to }
  return moved === 'from' ? { kind: 'custom', from, to: from } : { kind: 'custom', from: to, to }
}
export function spanOf(range: TimeRange, today: number): [number, number] {
  if (range.kind === 'custom') return [range.from, daysAfter(range.to, 1)]
  const from = startOf(range.kind, range.at ?? today)
  return [from, endOf(range.kind, from)]
}
export const holdsToday = (range: TimeRange, today: number): boolean => {
  const [from, to] = spanOf(range, today)
  return from <= today && today < to
}
export function steppedRange(range: TimeRange, by: -1 | 1, today: number): TimeRange {
  if (range.kind === 'custom') {
    const days = Math.round((daysAfter(range.to, 1) - range.from) / 86_400_000)
    const to = Math.min(daysAfter(range.to, days * by), today)
    return { kind: 'custom', from: daysAfter(to, 1 - days), to }
  }
  const from = stepped(range.kind, startOf(range.kind, range.at ?? today), by)
  if (from > today) return range
  return { kind: range.kind, at: from <= today && today < endOf(range.kind, from) ? null : from }
}
export function rangeOf(kind: TimeRange['kind'], range: TimeRange, today: number): TimeRange {
  if (kind === range.kind) return range
  const at = range.kind === 'custom' ? range.to : (range.at ?? today)
  if (kind === 'custom') {
    const to = Math.min(daysAfter(spanOf(range, today)[1], -1), today)
    return { kind, from: daysAfter(to, -6), to }
  }
  return { kind, at: startOf(kind, at) <= today && today < endOf(kind, startOf(kind, at)) ? null : at }
}
export function titleOf(range: TimeRange, today: number): string {
  const [from, to] = spanOf(range, today)
  const last = daysAfter(to, -1)
  const short = (at: number) => localDate(at, { day: 'numeric', month: 'short' })
  if (range.kind === 'day') {
    if (from === today) return 'Today'
    if (from === daysAfter(today, -1)) return 'Yesterday'
    return localDate(from, { weekday: 'short', day: 'numeric', month: 'short' })
  }
  if (range.kind === 'month') return localDate(from, { month: 'long', year: 'numeric' })
  if (range.kind === 'year') return localDate(from, { year: 'numeric' })
  return last === from ? short(from) : `${short(from)} to ${short(last)}`
}
