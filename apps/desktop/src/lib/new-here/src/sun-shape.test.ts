import { describe, expect, test } from 'vitest'
import {
  aimed,
  at,
  frameOutline,
  hovered,
  HUB,
  INNER,
  middleOf,
  OUTER,
  optionPiece,
  outlineOf,
  quarterPiece,
  RESTING,
  RING,
} from './sun-shape'

const COUNTS = [[1], [3, 1], [3, 1, 2], [2, 3, 6]]
const GROWN = { grown: 1, lift: 0, pull: 0 }
const everyOption = (see: (counts: number[], open: number, index: number, middle: number) => void) => {
  for (const counts of COUNTS)
    counts.forEach((count, open) => {
      for (let index = 0; index < count; index++) {
        const { from, to } = optionPiece(open, index, counts, GROWN)
        see(counts, open, index, (from + to) / 2)
      }
    })
}
describe('the wheel', () => {
  test('shares its circle between the groups there are, the first upward (lxorb/orden-issues#2557)', () => {
    for (const { length } of COUNTS) {
      const pieces = Array.from({ length }, (_, slot) => quarterPiece(slot, length))
      expect(pieces.map((one) => (one.from + one.to) / 2)).toEqual(pieces.map((_, slot) => middleOf(slot, length)))
      expect(pieces.reduce((sum, one) => sum + one.to - one.from, 0)).toBeCloseTo(360)
    }
  })
  test('is hit where it is drawn: every group, and every option once its group is open (lxorb/orden-issues#1803)', () => {
    everyOption((counts, open, index, middle) => {
      const group = at((HUB + INNER) / 2, middleOf(open, counts.length))
      expect(hovered(group, null, counts)).toEqual({ open, index: null })
      expect(aimed(group, null, counts)).toEqual({ aim: { open, index: null }, pull: 0 })
      const option = at(RING + 40, middle)
      expect(hovered(option, open, counts)).toEqual({ open, index })
      expect(aimed(option, open, counts)).toEqual({ aim: { open, index }, pull: 0 })
    })
  })
  test('is left alone from its middle, past its rim and beside the open options', () => {
    const counts = [3, 1, 2]
    for (const away of [at(HUB - 1, 0), at(OUTER + 20, 0), at(RING + 60, 72)])
      expect(hovered(away, 0, counts)).toEqual(RESTING)
    expect(hovered(at(RING + 40, 0), null, counts)).toEqual(RESTING)
  })
  test('counts what a finger goes past the rim as its pull', () => {
    expect(aimed(at(OUTER + 60, 0), 0, [3, 1, 2]).pull).toBeCloseTo(60)
  })
  test('grows into the page the same way round, its outer edge onto the side it points at', () => {
    const outline = outlineOf(optionPiece(1, 0, [1, 1, 1, 1], GROWN), 4)
    const frame = frameOutline(1, 4)
    expect(outline).toHaveLength(frame.length)
    expect([frame[0], frame[4]]).toEqual([
      [1, 0],
      [1, 1],
    ])
    expect(Math.hypot(...(outline[0] ?? [0, 0]))).toBeCloseTo(OUTER)
    expect(outline[0]?.[1]).toBeLessThan(outline[4]?.[1] ?? 0)
  })
})
