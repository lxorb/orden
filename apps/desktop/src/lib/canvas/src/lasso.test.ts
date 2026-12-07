import { expect, test } from 'vitest'
import { lassoPath } from './lasso'

test('a lasso of one point draws nothing yet', () => {
  expect(lassoPath([])).toBe('')
  expect(lassoPath([{ x: 1, y: 2 }])).toBe('')
})
test('a lasso closes back to where it began, on whole pixels', () => {
  expect(
    lassoPath([
      { x: 0.4, y: 0 },
      { x: 10.6, y: 0 },
      { x: 10, y: 9.5 },
    ]),
  ).toBe('M 0 0 L 11 0 L 10 10 Z')
})
