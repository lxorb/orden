import { expect, test } from 'vitest'
import { rulingStyle } from './ruling'

test('a page on the screen is ruled at the last pixel of each step, a grid both ways', () => {
  const across = 'repeating-linear-gradient(to bottom, transparent 0, transparent 21px, red 21px, red 22px)'
  expect(rulingStyle('lines', 22, 'red')).toContain(`background-image: ${across};`)
  expect(rulingStyle('grid', 22, 'red')).toContain(`${across}, ${across.replace('to bottom', 'to right')};`)
})
