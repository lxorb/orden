import { expect, test } from 'vitest'
import { atOnce, readBy, topOf } from './warm'

test('however small a window is, its page is wide enough for a word', () => {
  for (const wide of [20, 60, 110, 162, 500]) expect(wide * readBy(wide, 0.3)).toBeGreaterThan(169)
})
test('the windows drawn on the first frame stop where their pictures would cost too much', () => {
  expect(atOnce([])).toBe(0)
  expect(atOnce([1000, 1000, 1000])).toBe(3)
  expect(atOnce([200_000, 300_000, 200_000, 1000])).toBe(2)
  expect(atOnce([0, 0, 700_000])).toBe(2)
})
test('a note window reads from the top, without the heading that only repeats its title', () => {
  const doc = '# Trip to Lisbon\n\nFlights are booked.\n\n## Days\n\nBelem'
  expect(topOf(doc, 'Trip to Lisbon', 3)).toBe('Flights are booked.\n')
  expect(topOf(doc, 'Other name', 2)).toBe('# Trip to Lisbon\n\nFlights are booked.')
  expect(topOf('# Alone', 'Alone', 5)).toBe('')
  expect(topOf('plain words', 'plain words', 5)).toBe('plain words')
  expect(topOf('word '.repeat(20_000), 'Prose', 26).length).toBeLessThanOrEqual(27 * 120)
})
