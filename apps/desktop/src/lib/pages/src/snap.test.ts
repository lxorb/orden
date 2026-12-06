import { expect, test } from 'vitest'
import { SNAP_REACH, snapBy } from './snap'

test('the nearest page edge within reach on the screen is the one snapped to', () => {
  expect(snapBy([0, 1163, 2326], 1150, 1)).toBe(13)
  expect(snapBy([0, 1163, 2326], 1180, 1)).toBe(-17)
})
test('an edge out of reach is left alone', () => {
  expect(snapBy([0, 1163], 1163 - SNAP_REACH - 1, 1)).toBeNull()
  expect(snapBy([0, 1163], 600, 1)).toBeNull()
})
test('the reach is on the screen, so it shrinks on the page as the zoom grows', () => {
  expect(snapBy([0, 1163], 1153, 2)).toBe(10)
  expect(snapBy([0, 1163], 1143, 4)).toBeNull()
})
