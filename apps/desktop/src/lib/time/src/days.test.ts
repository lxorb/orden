import { addDays } from '@orden/markdown/days'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../../../../scripts/growth'
import {
  daysAfter,
  edgeAt,
  firstDay,
  HOUR,
  lasting,
  MINUTE,
  near,
  piecesIn,
  spanAt,
  stepped,
  ticking,
  wholeOf,
} from './days'
import type { Span } from './records'
import { dayOf, instantAt, midnightOf } from '../../platform/src/api'
import { chooseWeekStart } from '../../week/src/api'

const at = (day: number, hours: number, minutes = 0) => new Date(2026, 10, day, hours, minutes).getTime()
const span = (id: string, start: number, end: number | null, activity: string | null = 'uni') =>
  ({
    id,
    start,
    end,
    activity,
    tags: [],
    note: '',
    source: 'manual',
    place: null,
    label: null,
    device: null,
  }) satisfies Span
describe('the days time is counted in', () => {
  afterEach(() => vi.unstubAllEnvs())
  test.each(['Europe/Zurich', 'America/New_York', 'America/Havana', 'Australia/Lord_Howe'])(
    'every day, week, month and year in %s holds its days and ends where the next one starts',
    (zone) => {
      vi.stubEnv('TZ', zone)
      for (const first of [0, 1] as const) {
        chooseWeekStart(first)
        for (const range of ['day', 'week', 'month', 'year'] as const) {
          for (let day = '2026-01-01'; day < '2028-01-02'; day = addDays(day, 1)) {
            const [from, to] = spanAt(range, day)
            const noon = instantAt(day, '12:00')
            expect(from <= noon && noon < to).toBe(true)
            expect(spanAt(range, dayOf(to))[0]).toBe(to)
            expect(spanAt(range, dayOf(from))).toEqual([from, to])
            if (range === 'week') expect(new Date(from).getDay()).toBe(first)
            if (range === 'day') expect(daysAfter(noon, 1)).toBe(to)
          }
        }
      }
    },
  )
  test('steps by its own length', () => {
    expect(stepped('month', firstDay('month', '2026-11-05'), -1)).toBe('2026-10-01')
    expect(stepped('year', firstDay('year', '2026-11-05'), -1)).toBe('2025-01-01')
    expect(stepped('week', '2026-03-23', 1)).toBe('2026-03-30')
  })
  test('a clock typed for one edge of a block is the moment nearest to that edge that keeps the block whole', () => {
    const late = [at(4, 23, 40), at(5, 1, 30)] as const
    expect(edgeAt('start', '00:10', ...late)).toBe(at(5, 0, 10))
    expect(edgeAt('start', '23:50', at(5, 0, 10), at(5, 1, 30))).toBe(at(4, 23, 50))
    expect(edgeAt('end', '23:55', ...late)).toBe(at(4, 23, 55))
    expect(edgeAt('end', '07:00', at(4, 22), at(4, 22, 30))).toBe(at(5, 7))
    expect(edgeAt('end', '14:00', at(4, 9), at(5, 15))).toBe(at(5, 14))
    expect(edgeAt('start', '22:00', at(5, 9), at(5, 9, 30))).toBeNull()
    expect(edgeAt('end', '09:00', at(5, 9), at(5, 9, 5))).toBeNull()
    expect(edgeAt('start', '', ...late)).toBeNull()
  })
})
describe('the time spans add up to', () => {
  test('cuts a span at the edges of the range, across midnight', () => {
    const late = span('a', at(4, 23), at(5, 1))
    const pieces = piecesIn([late], at(5, 0), at(6, 0), at(6, 0))
    expect(pieces.map((one) => [one.from, one.to])).toEqual([[at(5, 0), at(5, 1)]])
  })
  test('a running span counts up to now', () => {
    const running = span('a', at(5, 9), null)
    const pieces = piecesIn([running], at(5, 0), at(6, 0), at(5, 10))
    expect(wholeOf(pieces)).toBe(HOUR)
  })
  test('a running span just started is still shown', () => {
    const running = span('a', at(5, 9), null)
    expect(piecesIn([running], at(5, 0), at(6, 0), at(5, 9))).toHaveLength(1)
  })
  test('overlapping spans count once', () => {
    const spans = [
      span('a', at(5, 9), at(5, 11)),
      span('b', at(5, 10), at(5, 12)),
      span('c', at(5, 10), at(5, 11), 'sport'),
    ]
    const pieces = piecesIn(spans, at(5, 0), at(6, 0), at(6, 0))
    expect(wholeOf(pieces)).toBe(3 * HOUR)
  })
  test('leaves out what is outside the range', () => {
    const pieces = piecesIn([span('a', at(3, 9), at(3, 10))], at(5, 0), at(6, 0), at(6, 0))
    expect(pieces).toEqual([])
  })
  test('is written as hours and minutes, and a timer with seconds', () => {
    expect(lasting(0)).toBe('0:00')
    expect(lasting(90 * MINUTE)).toBe('1:30')
    expect(lasting(25 * HOUR + 59_999)).toBe('25:00')
    expect(ticking(HOUR + 61_000)).toBe('1:01:01')
  })
})
describe('a long history of recorded time', () => {
  const plainly = (spans: readonly Span[], from: number, to: number, now: number) =>
    spans
      .flatMap((one) => {
        const end = one.end ?? Math.max(now, one.start)
        const cut = { span: one, from: Math.max(one.start, from), to: Math.min(end, to) }
        const kept = cut.to > cut.from || (one.end === null && one.start >= from && one.start < to)
        return kept ? [cut] : []
      })
      .sort((one, other) => one.from - other.from)
  test('finds the same pieces as looking at every span', () => {
    let seed = 7
    const next = (most: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % most
    }
    for (let round = 0; round < 200; round += 1) {
      const spans = Array.from({ length: next(40) }, (_, index) => {
        const start = at(1, 0) + next(72) * HOUR
        const end = next(8) === 0 ? null : start + next(30) * HOUR
        return span(`s${index}`, start, end, next(2) ? 'uni' : 'sport')
      })
      const sorted = [...spans].sort((one, other) => one.start - other.start)
      const from = at(1, 0) + next(80) * HOUR
      const to = from + next(30) * HOUR
      const now = at(1, 0) + next(100) * HOUR
      const uni = (one: Span) => one.activity === 'uni'
      for (const list of [spans, sorted]) {
        expect(piecesIn(list, from, to, now)).toEqual(plainly(list, from, to, now))
        expect(piecesIn(list, from, to, now, uni)).toEqual(plainly(list.filter(uni), from, to, now))
      }
    }
  })
  test('looking at one day costs the same after a year as after a week', () => {
    const now = at(20, 12)
    const histories = new Map<number, Span[]>()
    const history = (size: number) => {
      const known = histories.get(size)
      if (known) return known
      const spans = Array.from({ length: size }, (_, index) => {
        const start = now - (size - index) * 3 * MINUTE
        return span(`s${index}`, start, start + 2 * MINUTE)
      })
      histories.set(size, spans)
      return spans
    }
    const ratio = growth(
      (size) => {
        const spans = history(size)
        piecesIn(spans, midnightOf(now), daysAfter(midnightOf(now), 1), now)
        near(spans, now - 2 * MINUTE, Infinity)
      },
      2000,
      64,
    )
    expect(ratio).toBeLessThan(GROWS_AT_MOST)
  })
})
