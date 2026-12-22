import { describe, expect, test } from 'vitest'
import { EDGE, placeCard, STOPS, stopAfter } from './guide'

const card = { width: 320, height: 160 }
describe('the guide behind Show me around', () => {
  test('passes over a stop whose part is not on screen, and ends after the last', () => {
    const missing = new Set(['press', 'write'])
    const walked: number[] = []
    for (let at = -1; at < STOPS.length;) {
      at = stopAfter(at, (stop) => !missing.has(stop.does))
      walked.push(at)
    }
    const read = STOPS.flatMap((stop, index) => (stop.does === 'read' ? [index] : []))
    expect(walked).toEqual([...read, STOPS.length])
  })
  test('keeps the card inside the window, and off the part it lights wherever a side has room', () => {
    for (const width of [480, 700, 1280, 1920]) {
      for (const height of [420, 800, 1200]) {
        for (const x of [0, 0.3, 0.6, 0.95]) {
          for (const y of [0, 0.4, 0.9]) {
            const target = { x: x * width, y: y * height, width: 0.05 * width, height: 0.1 * height }
            const { side, left, top } = placeCard(target, card, { width, height }, 44)
            expect(left).toBeGreaterThanOrEqual(EDGE)
            expect(left + card.width).toBeLessThanOrEqual(width - EDGE)
            expect(top).toBeGreaterThanOrEqual(EDGE)
            expect(top + card.height).toBeLessThanOrEqual(height - EDGE)
            const apart =
              left >= target.x + target.width ||
              left + card.width <= target.x ||
              top >= target.y + target.height ||
              top + card.height <= target.y
            expect(apart).toBe(side !== 'within')
          }
        }
      }
    }
  })
  test('sets the card at the foot of a part that fills the window, and in the middle where there is none', () => {
    const room = { width: 1280, height: 800 }
    expect(placeCard({ x: 0, y: 40, width: 1280, height: 760 }, card, room, EDGE)).toEqual({
      side: 'within',
      left: 480,
      top: 624,
    })
    expect(placeCard(null, card, room, EDGE)).toEqual({ side: 'within', left: 480, top: 320 })
  })
})
