import { describe, expect, test } from 'vitest'
import { autoScrollBy, slotsFor } from '../src/api'

const HEIGHT = 28
const ROOM = 20 * HEIGHT
describe('a drag held near the edge of the list', () => {
  const near = (y: number) => autoScrollBy(y, ROOM, HEIGHT, HEIGHT / 2)
  test('scrolls up at the top and down at the bottom', () => {
    expect(near(0)).toBe(-HEIGHT / 2)
    expect(near(ROOM)).toBe(HEIGHT / 2)
  })
  test('faster the closer to the edge it is', () => {
    expect(near(HEIGHT / 2)).toBe(-HEIGHT / 4)
    expect(near(ROOM - HEIGHT / 2)).toBe(HEIGHT / 4)
  })
  test('and nothing at all over a list with no room to scroll', () => {
    expect(autoScrollBy(0, 0, HEIGHT, HEIGHT / 2)).toBe(0)
  })
})
describe('the element each row is drawn in', () => {
  const made = (held: ReadonlyMap<string, number>, next: ReadonlyMap<string, number>) =>
    [...next.values()].filter((one) => ![...held.values()].includes(one)).length
  const first = slotsFor(new Map(), ['a', 'b', 'c'])
  test('stays the same while the row is drawn, whatever moves around it', () => {
    const next = slotsFor(first, ['x', 'a', 'c'])
    expect(next.get('a')).toBe(first.get('a'))
    expect(next.get('c')).toBe(first.get('c'))
    expect(made(first, next)).toBe(1)
  })
  test('is handed over, in order, when every row drawn is a new one', () => {
    const next = slotsFor(first, ['p', 'q', 'r', 's'])
    expect(['p', 'q', 'r'].map((key) => next.get(key))).toEqual(['a', 'b', 'c'].map((key) => first.get(key)))
    expect(made(first, next)).toBe(1)
  })
  test('is one element each, never two rows in one', () => {
    const next = slotsFor(slotsFor(first, ['x', 'a']), ['y', 'z', 'x'])
    expect(new Set(next.values()).size).toBe(3)
  })
})
