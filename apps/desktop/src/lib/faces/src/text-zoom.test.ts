import { expect, test } from 'vitest'
import { zoomOf } from './text-zoom'

test('the system text size is read off a 100px probe, and anything unreadable is no zoom (#2286)', () => {
  expect(zoomOf('200px')).toBe(2)
  expect(zoomOf('85px')).toBe(0.85)
  expect(zoomOf('')).toBe(1)
  expect(zoomOf('0px')).toBe(1)
})
