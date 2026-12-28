import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { animate, during, IDLE, MOVES, turns } from './animate'
import { asleep, drawn, LOOKS, MOODS, type Drawn } from './faces'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const span = (path: string, nth: number) => {
  const along = (odd: number) => (path.match(/-?[\d.]+/g) ?? []).map(Number).filter((_, at) => at % 2 === odd)
  const [left, right, top, bottom] = [0, 1].flatMap((odd) => [Math.min(...along(odd)), Math.max(...along(odd))])
  const unseen = nth === 2 && Math.abs(top! - bottom!) < 0.1
  return unseen ? 'nothing' : [left, right, top, bottom].map((n) => Math.round(n!))
}
const spans = (face: Drawn) => face.map((part) => part.map(span))

test.each(MOODS)('%s starts every movement where the last one ended, and keeps its brackets in place', (mood) => {
  const { rest, moves } = LOOKS[mood]
  for (const frames of moves) {
    let now = drawn(rest)
    for (const face of [...frames.map((one) => ({ ...rest, ...one.change })), rest]) {
      for (const turn of turns(now, drawn(face))) {
        expect(spans(turn.from)).toEqual(spans(now))
        expect(spans(during(turn, turn.ms - 0.001))).toEqual(spans(turn.to))
        now = turn.to
        if (face.arms === rest.arms) expect([now[0], now[4]]).toEqual([drawn(rest)[0], drawn(rest)[4]])
      }
      expect(spans(now)).toEqual(spans(drawn(face)))
    }
  }
})
test('opens its eyes, waits, moves a few times and then rests for good', () => {
  const rest = drawn(LOOKS.happy.rest)
  const seen: Drawn[] = []
  const show = (now: Drawn) => String(now) === String(seen.at(-1)) || seen.push(now)
  animate(LOOKS.happy, show, { random: () => 0 })
  expect(seen[0]).toEqual(asleep(rest))
  vi.advanceTimersByTime(IDLE.least - 1)
  expect(seen.at(-1)).toEqual(rest)
  vi.advanceTimersByTime(60_000)
  const shown = seen.length
  expect(seen.filter((face) => String(face) === String(asleep(rest)))).toHaveLength(1 + MOVES)
  vi.advanceTimersByTime(600_000)
  expect(seen).toHaveLength(shown)
  expect(seen.at(-1)).toEqual(rest)
})
test('keeps moving when asked to, until it is stopped', () => {
  const show = vi.fn()
  const stop = animate(LOOKS.thinking, show, { moves: Infinity })
  vi.advanceTimersByTime(60_000)
  show.mockClear()
  vi.advanceTimersByTime(10_000)
  expect(show).toHaveBeenCalled()
  stop()
  show.mockClear()
  vi.advanceTimersByTime(60_000)
  expect(show).not.toHaveBeenCalled()
})
