import { addDays, addMonths, weekday } from '@orden/bases/dates'
import { dayOf, instantAt } from '../../platform/src/api'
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
export const daysAfter = (at: number, count: number): number => instantAt(addDays(dayOf(at), count))
export function firstDay(range: Range, day: string): string {
  if (range === 'week') return addDays(day, -((weekday(day) - weekStart() + 7) % 7))
  if (range === 'month') return `${day.slice(0, 7)}-01`
  return range === 'year' ? `${day.slice(0, 4)}-01-01` : day
}
export function stepped(range: Range, day: string, by: number): string {
  if (range === 'day' || range === 'week') return addDays(day, range === 'week' ? 7 * by : by)
  return addMonths(day, range === 'year' ? 12 * by : by)
}
export function spanAt(range: Range, day: string): [number, number] {
  const first = firstDay(range, day)
  return [instantAt(first), instantAt(stepped(range, first, 1))]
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
export function wholeOf(pieces: readonly Piece[]): number {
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
export function lasting(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / MINUTE)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}
export function ticking(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  const rest = String(seconds % 60).padStart(2, '0')
  return `${lasting(seconds * 1000)}:${rest}`
}
const START_BACK = 6 * HOUR
const OVERNIGHT = 16 * HOUR
export function edgeAt(edge: 'start' | 'end', clock: string, start: number, end: number): number | null {
  const was = edge === 'start' ? start : end - 1
  const day = dayOf(was)
  const [least, most] =
    edge === 'start'
      ? [Math.min(instantAt(day), start - START_BACK), end - 1]
      : [start + 1, Math.max(instantAt(addDays(day, 1)), start + OVERNIGHT)]
  const [nearest] = [-1, 0, 1]
    .map((days) => instantAt(addDays(day, days), clock))
    .filter((at) => at >= least && at <= most)
    .sort((one, other) => Math.abs(one - was) - Math.abs(other - was))
  return nearest ?? null
}
