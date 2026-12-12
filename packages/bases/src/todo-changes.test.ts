import { describe, expect, test } from 'vitest'
import { labelsChanged, occurrenceOf, otherOccurrence, overLimit } from './index'

describe('a change to a todo, the same on a device and on the account', () => {
  test('labels named to add and take off change those only, on the labels it has now, cleaned as labels are', () => {
    const cases: [readonly string[], Parameters<typeof labelsChanged>[1], string[]][] = [
      [['home', 'trip'], { add: ['  family '], remove: [' home'] }, ['trip', 'family']],
      [['home'], { add: ['home'] }, ['home']],
      [['home', 'trip'], { labels: ['only'] }, ['only']],
      [['x'], { labels: ['a', 'b'], add: ['c', 'b'], remove: ['b', 'a'] }, ['c', 'b']],
      [['x'], { labels: [] }, []],
      [['x'], { add: ['', '  '] }, ['x']],
    ]
    for (const [now, change, after] of cases) expect(labelsChanged(now, change)).toEqual(after)
  })
  test('a todo is refused past the same limits, in the same words, on a device and on the account', () => {
    const labels = (count: number, long = 1) => Array.from({ length: count }, (_, at) => `${'l'.repeat(long)}${at}`)
    expect(overLimit({ title: 't'.repeat(500), description: 'd'.repeat(8000), labels: labels(20) })).toBeNull()
    expect(overLimit({ title: 't'.repeat(501) })).toBe('a title is at most 500 characters')
    expect(overLimit({ description: 'd'.repeat(8001) })).toBe('a description is at most 8000 characters')
    expect(overLimit({ labels: labels(21) })).toBe('a todo has at most 20 labels')
    expect(overLimit({ labels: ['l'.repeat(51)] })).toBe('a label is at most 50 characters')
    expect(overLimit({ labels: labelsChanged(labels(20), { add: ['one more'] }) })).toBe('a todo has at most 20 labels')
  })
  test('a tick names the date a todo is on, its deadline or else its start, and a stale one says where it is', () => {
    expect(occurrenceOf({ start: '2026-11-10', deadline: '2026-11-15' })).toBe('2026-11-15')
    expect(occurrenceOf({ start: '2026-11-10', deadline: null })).toBe('2026-11-10')
    expect(occurrenceOf({ start: null, deadline: null })).toBeNull()
    expect(otherOccurrence('2026-12-15')).toBe('the todo is on 2026-12-15 now, not on the date this tick was for')
    expect(otherOccurrence(null)).toBe('the todo has no date now, not the date this tick was for')
  })
})
