import { describe, expect, test } from 'vitest'
import {
  aimed,
  hovered,
  angleOf,
  arcPath,
  at,
  frameOutline,
  HUB,
  INNER,
  OUTER,
  optionAt,
  optionPiece,
  outlineOf,
  PULL,
  RING,
  quarterOf,
  quarterPiece,
  slotOf,
  spanOf,
} from './sun-shape'

const near = (value: number, to: number) => expect(Math.abs(value - to)).toBeLessThan(1e-6)
describe('the sun', () => {
  test('counts its angles from the top, clockwise', () => {
    near(at(10, 0)[0], 0)
    near(at(10, 0)[1], -10)
    near(at(10, 90)[0], 10)
    near(at(10, 90)[1], 0)
    near(angleOf(0, -10), 0)
    near(angleOf(10, 0), 90)
    near(angleOf(0, 10), 180)
    near(angleOf(-10, 0), 270)
  })
  test('has its four quarters where the arrows point: up, right, down, left', () => {
    expect([slotOf(0, -50), slotOf(50, 0), slotOf(0, 50), slotOf(-50, 0)]).toEqual([0, 1, 2, 3])
    expect(slotOf(30, -50)).toBe(0)
    expect(slotOf(50, -30)).toBe(1)
  })
  test('draws nothing for a piece too thin or too narrow to see', () => {
    expect(arcPath({ inner: 100, outer: 100.5, from: 0, to: 40 })).toBe('')
    expect(arcPath({ inner: 100, outer: 200, from: 10, to: 10.5 })).toBe('')
    expect(arcPath({ inner: 100, outer: 200, from: 0, to: 40 })).toMatch(/^M.*A200 200 0 0 1 .*L.*A100 100 0 0 0 .*Z$/)
  })
  test('keeps a group of many options no wider than half the sun', () => {
    expect(spanOf(3)).toBe(46)
    expect(spanOf(5) * 5).toBeLessThanOrEqual(200)
  })
})

describe('an option', () => {
  test('grows out of its quarter and fans out from its middle while it opens', () => {
    const shut = optionPiece(0, 0, 3, 0, 0, 0)
    const open = optionPiece(0, 0, 3, 1, 1, 0)
    expect(shut.outer).toBe(shut.inner)
    near(shut.from, 0)
    near(shut.to, 0)
    expect(open.outer).toBe(OUTER + 5)
    near(open.from, -69)
    near(open.to, -23)
  })
  test('stretches with the finger, and widens, when pulled', () => {
    const pulled = optionPiece(3, 1, 2, 1, 1, PULL)
    expect(pulled.outer).toBe(OUTER + 5 + PULL)
    expect(pulled.to - pulled.from).toBeCloseTo(46 * 1.3)
  })
  test('is found by the angle it stands at, loosely past the ends only when asked', () => {
    expect(optionAt(0, 3, 320, false)).toBe(0)
    expect(optionAt(0, 3, 0, false)).toBe(1)
    expect(optionAt(0, 3, 30, false)).toBe(2)
    expect(optionAt(0, 3, 120, false)).toBeNull()
    expect(optionAt(0, 3, 120, true)).toBe(2)
  })
})

describe('a finger dragged out from the middle', () => {
  const counts = [3, 1, 3, 2]
  const toward = (reach: number, angle: number) => at(reach, angle)
  test('aims at nothing while still in the middle', () => {
    expect(aimed(...toward(HUB - 1, 0), null, counts)).toEqual({ open: null, index: null, pull: 0 })
  })
  test('opens the quarter it points into', () => {
    expect(aimed(...toward((HUB + INNER) / 2, 270), null, counts)).toEqual({ open: 3, index: null, pull: 0 })
  })
  test('picks the option it points at once past the quarters, keeping to the open group', () => {
    expect(aimed(...toward(RING + 40, 250), 3, counts)).toEqual({ open: 3, index: 0, pull: 0 })
    expect(aimed(...toward(RING + 40, 300), 3, counts)).toEqual({ open: 3, index: 1, pull: 0 })
  })
  test('is measured past the edge of the option as a pull', () => {
    expect(aimed(...toward(OUTER + 60, 250), 3, counts).pull).toBeCloseTo(60)
  })
  test('with three groups, opens the third of the circle it points into (#2557)', () => {
    expect(aimed(...toward((HUB + INNER) / 2, 240), null, [3, 1, 2])).toEqual({ open: 2, index: null, pull: 0 })
    expect(aimed(...toward((HUB + INNER) / 2, 100), null, [3, 1, 2])).toEqual({ open: 1, index: null, pull: 0 })
  })
})

describe('the wedges', () => {
  test('share the whole circle between however many groups there are, with no wedge left over (#2557)', () => {
    for (const slots of [1, 2, 3, 4]) {
      const pieces = Array.from({ length: slots }, (_, slot) => quarterPiece(slot, slots))
      expect(pieces.reduce((sum, one) => sum + one.to - one.from, 0)).toBeCloseTo(360)
      pieces.forEach((one, slot) =>
        expect(one.from).toBeCloseTo(slot === 0 ? -180 / slots : (pieces[slot - 1]?.to ?? 0)),
      )
    }
  })
  test('keep the four quarters where they were when all four groups are there', () => {
    expect([0, 1, 2, 3].map((slot) => quarterPiece(slot, 4).from)).toEqual([-45, 45, 135, 225])
    expect([0, 1, 2, 3].map((slot) => quarterOf(slot, 4))).toEqual([0, 1, 2, 3])
    expect([0, 1, 2].map((slot) => quarterOf(slot, 3))).toEqual([0, 1, 3])
  })
})
describe('the morph', () => {
  test('walks the piece and the frame round the same way, outer edge onto the screen edge on its side', () => {
    const piece = optionPiece(0, 1, 3, 1, 1, 0)
    const outline = outlineOf(piece, 4)
    expect(outline).toHaveLength(16)
    expect(frameOutline(0, 4)[0]).toEqual([0, 0])
    expect(frameOutline(1, 4)[0]).toEqual([1, 0])
    expect(frameOutline(2, 4)[0]).toEqual([1, 1])
    expect(frameOutline(3, 4)[0]).toEqual([0, 1])
    const [x, y] = outline[0] ?? [0, 0]
    expect(Math.hypot(x, y)).toBeCloseTo(piece.outer)
    expect(x).toBeLessThan(0)
  })
})

describe('a pointer over the wheel (lxorb/orden-issues#1803)', () => {
  const counts = [3, 1, 2]
  test('opens the quarter it is over, and nothing from the middle or past a closed quarter', () => {
    expect(hovered(...at((HUB + INNER) / 2, 0), null, counts)).toEqual({ open: 0, index: null })
    expect(hovered(...at((HUB + INNER) / 2, 120), 0, counts)).toEqual({ open: 1, index: null })
    expect(hovered(...at(HUB - 1, 0), 0, counts)).toEqual({ open: null, index: null })
    expect(hovered(...at(RING + 40, 0), null, counts)).toEqual({ open: null, index: null })
  })
  test('picks each option by the place it ends up at, also between two of them', () => {
    const picked = [-68, -46, -24, -22, 0, 22, 24, 46, 68].map((angle) => hovered(...at(RING + 60, angle), 0, counts))
    expect(picked.map((one) => one.index)).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2])
    expect(hovered(...at(RING - 4, 46), 0, counts)).toEqual({ open: 0, index: null })
  })
  test('is off the wheel past the ends and the rim of the open options', () => {
    expect(hovered(...at(RING + 60, 72), 0, counts).open).toBeNull()
    expect(hovered(...at(OUTER + 20, 0), 0, counts).open).toBeNull()
  })
})
