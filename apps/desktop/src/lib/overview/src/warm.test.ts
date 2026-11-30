import { expect, test } from 'vitest'
import { atOnce } from './warm'

test('the windows drawn on the first frame stop where their pictures would cost too much', () => {
  expect(atOnce([])).toBe(0)
  expect(atOnce([1000, 1000, 1000])).toBe(3)
  expect(atOnce([200_000, 300_000, 200_000, 1000])).toBe(2)
  expect(atOnce([0, 0, 700_000])).toBe(2)
})
