import { expect, test } from 'vitest'
import { positionOf, sectionAt } from '../src/places'

const OFFSETS = [0, 100, 260, 470]
test.each([
  [0, OFFSETS, { index: 0, fraction: 0 }],
  [100, OFFSETS, { index: 1, fraction: 0 }],
  [180, OFFSETS, { index: 1, fraction: 0.5 }],
  [365, OFFSETS, { index: 2, fraction: 0.5 }],
  [470, OFFSETS, { index: 3, fraction: 0 }],
  [600, OFFSETS, { index: 3, fraction: 1 }],
  [20, [40, 100], { index: -1, fraction: 0.5 }],
  [-40, [40, 100], { index: -1, fraction: 0 }],
  [150, [], { index: -1, fraction: 0.25 }],
])('the place %i among %j is %j, and that place again', (position, offsets, section) => {
  expect(sectionAt(position, offsets, 600)).toEqual(section)
  expect(positionOf(section, offsets, 600)).toBe(Math.max(0, position))
})
test('a fraction outside nought and one is held to them', () => {
  expect([-3, 9].map((fraction) => positionOf({ index: 1, fraction }, OFFSETS, 600))).toEqual([100, 260])
})
