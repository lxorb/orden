import { expect, test } from 'vitest'
import { rulingCss } from './ruling'

test('lines are drawn at the step asked for', () => {
  expect(rulingCss('lines', 22)).toBe(
    'repeating-linear-gradient(to bottom, transparent 0, transparent 21px, var(--canvas-dot) 21px, var(--canvas-dot) 22px)',
  )
})
test('a grid is lines both ways at the same step', () => {
  const grid = rulingCss('grid', 30, 'red')
  expect(grid).toContain('to bottom, transparent 0, transparent 29px, red 29px, red 30px')
  expect(grid).toContain('to right, transparent 0, transparent 29px, red 29px, red 30px')
})
test('a blank page has no ruling', () => {
  expect(rulingCss('blank', 0)).toBe('none')
})
