import { type Place, placesOf } from './counted'
import { HOUR, piecesIn } from './days'
import type { Minute } from './minutes'
import type { Lane, Span } from './records'

export const NAMED_LANES: readonly { lane: Lane; label: string }[] = [
  { lane: 'space', label: 'Spaces' },
  { lane: 'site', label: 'Websites' },
  { lane: 'tab', label: 'Tabs' },
  { lane: 'app', label: 'Apps' },
]
export const activeIn = (minutes: readonly Minute[], from: number, to: number): number =>
  minutes.reduce((sum, one) => (one.at >= from && one.at < to ? sum + one.active * 1000 : sum), 0)
export function placesIn(
  spans: readonly Span[],
  from: number,
  to: number,
  now: number,
): { lane: Lane; label: string; list: Place[] }[] {
  const pieces = piecesIn(spans, from, to, now)
  return NAMED_LANES.map((one) => ({ ...one, list: placesOf(pieces, one.lane) }))
}
export function hoursShown(
  from: number,
  to: number,
  moments: readonly number[],
  least: readonly [number, number] = [8, 18],
): [number, number] {
  const inside = moments.filter((one) => one >= from && one <= to)
  const early = inside.reduce((low, one) => Math.min(low, one), from + least[0] * HOUR)
  const late = inside.reduce((high, one) => Math.max(high, one), from + least[1] * HOUR)
  const start = Math.max(from, from + Math.floor((early - from) / HOUR) * HOUR)
  const end = Math.min(to, from + Math.ceil((late - from) / HOUR) * HOUR)
  return [start, Math.max(end, start + HOUR)]
}
