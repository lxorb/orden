import { describe, expect, test } from 'vitest'
import { escaped, RESTING, walked } from './sun-keys'

const counts = [3, 1, 2, 2]
describe('the arrows on the sun', () => {
  test('open the quarter they point at with nothing picked, as a new tab starts (lxorb/orden-issues#1727)', () => {
    expect(walked(RESTING, 'ArrowUp', counts)).toEqual({ open: 0, index: null })
    expect(walked(RESTING, 'ArrowLeft', counts)).toEqual({ open: 3, index: null })
  })
  test('with three groups, point at the nearest of the three, and with none do nothing (#2557)', () => {
    const three = [2, 1, 1]
    expect(walked(RESTING, 'ArrowUp', three)).toEqual({ open: 0, index: null })
    expect(walked(RESTING, 'ArrowRight', three)).toEqual({ open: 1, index: null })
    expect(walked(RESTING, 'ArrowDown', three)).toEqual({ open: 2, index: null })
    expect(walked({ open: 1, index: 0 }, 'ArrowLeft', three)).toEqual(RESTING)
    expect(walked(RESTING, 'ArrowUp', [])).toBeNull()
  })
  test('across an open quarter walk its options clockwise and back, stopping at the ends', () => {
    const notes = { open: 0, index: null }
    expect(walked(notes, 'ArrowRight', counts)).toEqual({ ...notes, index: 0 })
    expect(walked(notes, 'ArrowLeft', counts)).toEqual({ ...notes, index: 2 })
    expect(walked({ ...notes, index: 2 }, 'ArrowRight', counts)).toEqual({ ...notes, index: 2 })
    expect(walked({ ...notes, index: 1 }, 'ArrowLeft', counts)).toEqual({ ...notes, index: 0 })
  })
  test('turn with the quarter, so clockwise is down on the right and up on the left', () => {
    const right = { open: 1, index: null }
    expect(walked({ open: 3, index: null }, 'ArrowUp', counts)).toEqual({ open: 3, index: 0 })
    expect(walked(right, 'ArrowDown', counts)).toEqual({ ...right, index: 0 })
  })
  test('outward pick the middle option, inward close the quarter', () => {
    expect(walked({ open: 0, index: null }, 'ArrowUp', counts)).toEqual({ open: 0, index: 1 })
    expect(walked({ open: 0, index: 2 }, 'ArrowDown', counts)).toEqual(RESTING)
  })
  test('leave every other key alone', () => {
    expect(walked(RESTING, 'Enter', counts)).toBeNull()
    expect(walked(RESTING, ' ', counts)).toBeNull()
  })
})
describe('Escape on the sun', () => {
  test('closes an open quarter', () => {
    expect(escaped({ open: 2, index: 1 })).toEqual(RESTING)
    expect(escaped({ open: 0, index: null })).toEqual(RESTING)
  })
  test('is not taken with no quarter open, so it reaches what lies under the sun', () => {
    expect(escaped(RESTING)).toBeNull()
  })
})
