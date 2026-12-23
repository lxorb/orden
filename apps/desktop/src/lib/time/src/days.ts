import { midnightOf } from '../../platform/src/api'
import { weekStart } from '../../week/src/api'
import type { Span } from './records'

export const HOUR = 3_600_000
export const MINUTE = 60_000
export const counts = (ms: number): boolean => ms >= MINUTE / 2
export type Range = 'day' | 'week' | 'month' | 'year'
export interface Piece {
  span: Span
  from: number
  to: number
}
export interface Total {
  activity: string | null
  ms: number
}
export function daysAfter(day: number, count: number): number {
  const date = new Date(day)
  date.setDate(date.getDate() + count)
  return midnightOf(date.getTime())
}
export function startOf(range: Range, at: number): number {
  const date = new Date(midnightOf(at))
  if (range === 'week') date.setDate(date.getDate() - ((date.getDay() - weekStart() + 7) % 7))
  if (range === 'month') date.setDate(1)
  if (range === 'year') date.setMonth(0, 1)
  return date.getTime()
}
export function endOf(range: Range, start: number): number {
  if (range === 'day') return daysAfter(start, 1)
  if (range === 'week') return daysAfter(start, 7)
  const date = new Date(start)
  if (range === 'year') date.setFullYear(date.getFullYear() + 1)
  else date.setMonth(date.getMonth() + 1)
  return date.getTime()
}
export function stepped(range: Range, start: number, by: number): number {
  if (range === 'day') return daysAfter(start, by)
  if (range === 'week') return daysAfter(start, 7 * by)
  const date = new Date(start)
  if (range === 'year') date.setFullYear(date.getFullYear() + by)
  else date.setMonth(date.getMonth() + by)
  return date.getTime()
}
interface Reach {
  size: number
  ends: Float64Array | null
}
const reaches = new WeakMap<readonly Span[], Reach>()
function reachOf(spans: readonly Span[]): Float64Array | null {
  const known = reaches.get(spans)
  if (known?.size === spans.length) return known.ends
  let ends: Float64Array | null = new Float64Array(spans.length)
  let most = -Infinity
  let last = -Infinity
  for (const [index, span] of spans.entries()) {
    if (span.start < last) {
      ends = null
      break
    }
    last = span.start
    most = Math.max(most, span.end ?? Infinity)
    ends[index] = most
  }
  reaches.set(spans, { size: spans.length, ends })
  return ends
}
function firstWhere(size: number, past: (index: number) => boolean): number {
  let low = 0
  let high = size
  while (low < high) {
    const middle = (low + high) >>> 1
    if (past(middle)) high = middle
    else low = middle + 1
  }
  return low
}
export const during = <T extends { readonly at: number }>(sorted: readonly T[], from: number, to: number): T[] => {
  const first = (at: number) => firstWhere(sorted.length, (index) => (sorted[index]?.at ?? at) >= at)
  return sorted.slice(first(from), first(to))
}
export function near(spans: readonly Span[], from: number, to: number): readonly Span[] {
  const ends = reachOf(spans)
  if (!ends) return spans
  const last = firstWhere(spans.length, (index) => (spans[index]?.start ?? to) >= to)
  const first = firstWhere(last, (index) => (ends[index] ?? from) >= from)
  return spans.slice(first, last)
}
export function piecesIn(
  spans: readonly Span[],
  from: number,
  to: number,
  now: number,
  only: (span: Span) => boolean = () => true,
): Piece[] {
  const out: Piece[] = []
  for (const span of near(spans, from, to)) {
    if (!only(span)) continue
    const end = span.end ?? Math.max(now, span.start)
    const cut = { span, from: Math.max(span.start, from), to: Math.min(end, to) }
    if (cut.to > cut.from || (span.end === null && span.start >= from && span.start < to)) {
      out.push(cut)
    }
  }
  return out.sort((one, other) => one.from - other.from)
}
function covered(pieces: readonly Piece[]): number {
  const sorted = [...pieces].sort((one, other) => one.from - other.from)
  let ms = 0
  let reach = -Infinity
  for (const piece of sorted) {
    if (piece.to <= reach) continue
    ms += piece.to - Math.max(piece.from, reach)
    reach = piece.to
  }
  return ms
}
export function totalsOf(pieces: readonly Piece[]): Total[] {
  const by = new Map<string | null, Piece[]>()
  for (const piece of pieces) {
    const list = by.get(piece.span.activity) ?? []
    list.push(piece)
    by.set(piece.span.activity, list)
  }
  return [...by]
    .map(([activity, list]) => ({ activity, ms: covered(list) }))
    .filter((one) => counts(one.ms))
    .sort((one, other) => other.ms - one.ms)
}
export const wholeOf = (pieces: readonly Piece[]): number => covered(pieces)
export function lasting(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / MINUTE)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}
export function ticking(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  const rest = String(seconds % 60).padStart(2, '0')
  return `${lasting(seconds * 1000)}:${rest}`
}
export const atClock = (day: number, hours: number, minutes = 0): number => new Date(day).setHours(hours, minutes)
const START_BACK = 6 * HOUR
const OVERNIGHT = 16 * HOUR
export function edgeAt(edge: 'start' | 'end', clock: string, start: number, end: number): number | null {
  const found = /^(\d{2}):(\d{2})$/.exec(clock)
  if (!found) return null
  const was = edge === 'start' ? start : end - 1
  const today = midnightOf(was)
  const [least, most] =
    edge === 'start'
      ? [Math.min(today, start - START_BACK), end - 1]
      : [start + 1, Math.max(daysAfter(today, 1), start + OVERNIGHT)]
  const [nearest] = [-1, 0, 1]
    .map((days) => atClock(daysAfter(today, days), Number(found[1]), Number(found[2])))
    .filter((at) => at >= least && at <= most)
    .sort((one, other) => Math.abs(one - was) - Math.abs(other - was))
  return nearest ?? null
}
export function clockOf(at: number): string {
  const date = new Date(at)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
