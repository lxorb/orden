import { describe, expect, test } from 'vitest'
import { EDGE, PATIENCE, placeCard, STOPS, stopAfter, walked } from './guide'

const card = { width: 320, height: 160 }
describe('the guide behind Show me around', () => {
  test('waits for a part this window has and has not drawn yet, a while and no longer, and passes only over one it does not have (lxorb/orden-issues#2698)', () => {
    const now = { notes: true, writing: false, bars: true, left: false, right: false }
    const late = () => false
    const there = () => true
    const start = { at: 0, to: stopAfter(0, now), since: 0 }
    expect(walked(start, now, late, PATIENCE)).toEqual(start)
    expect(walked(start, now, there, PATIENCE)).toMatchObject({ at: 1, to: null })
    const pressed = { at: 1, to: null, since: 0 }
    expect(walked(pressed, now, there, 1)).toMatchObject({ at: 1, to: null })
    const writing = { ...now, writing: true }
    expect(walked(pressed, writing, late, 1)).toMatchObject({ at: 1, to: 2 })
    expect(walked(pressed, writing, there, 1)).toMatchObject({ at: 2, to: null })
    expect(walked(pressed, writing, late, PATIENCE + 1)).toMatchObject({ at: 3, to: null })
    expect(walked({ ...pressed, to: 2 }, now, late, 1)).toMatchObject({ at: 1, to: null })
    const asked = { at: 6, to: stopAfter(6, now), since: 0 }
    expect(walked(asked, now, late, 1)).toEqual(asked)
    expect(walked(asked, now, there, 1)).toMatchObject({ at: 8, to: null })
    expect(stopAfter(0, { ...now, notes: false })).toBe(4)
    expect(stopAfter(3, { ...now, bars: false })).toBe(STOPS.length - 1)
    expect(stopAfter(STOPS.length - 1, now)).toBe(STOPS.length)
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
