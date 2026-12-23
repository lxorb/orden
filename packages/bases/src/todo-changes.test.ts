import { describe, expect, test } from 'vitest'
import { labelsChanged, occurrenceOf, otherOccurrence, overLimit, todoTimes } from './index'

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
  test('a todo already past a limit may be brought back under it step by step, but not made longer', () => {
    const labels = (count: number) => Array.from({ length: count }, (_, at) => `l${at}`)
    const was = { title: 't'.repeat(600), description: 'd'.repeat(9000), labels: [...labels(25), 'x'.repeat(60)] }
    expect(overLimit({ labels: was.labels.slice(1) }, was)).toBeNull()
    expect(overLimit({ labels: was.labels }, was)).toBeNull()
    expect(overLimit({ labels: [...was.labels, 'one more'] }, was)).toBe('a todo has at most 20 labels')
    expect(overLimit({ labels: [...labels(25), 'y'.repeat(60)] }, was)).toBe('a label is at most 50 characters')
    expect(overLimit({ title: 't'.repeat(599) }, was)).toBeNull()
    expect(overLimit({ title: 't'.repeat(601) }, was)).toBe('a title is at most 500 characters')
    expect(overLimit({ description: 'd'.repeat(8999) }, was)).toBeNull()
    expect(overLimit({ description: 'd'.repeat(9001) }, was)).toBe('a description is at most 8000 characters')
    expect(overLimit({ title: 'Pack' }, was)).toBeNull()
    expect(overLimit({ labels: labels(21) })).toBe('a todo has at most 20 labels')
    expect(overLimit({ labels: labels(20) }, { labels: [] })).toBeNull()
    const spaced = `${'x'.repeat(30)}  ${'y'.repeat(30)}`
    expect(overLimit({ labels: labelsChanged([spaced], { add: ['short'] }) }, { labels: [spaced] })).toBeNull()
  })
  test('labels are counted as they are kept, cleaned and once each, so empty and repeated old labels make no room', () => {
    const labels = (count: number) => Array.from({ length: count }, (_, at) => `l${at}`)
    const was = { labels: [...labels(19), 'l0', ' l1 ', '', '  '] }
    expect(overLimit({ labels: labels(21) }, was)).toBe('a todo has at most 20 labels')
    expect(overLimit({ labels: [...labels(20), 'l0', ' l1 '] }, was)).toBeNull()
    expect(overLimit({ labels: labels(20) }, was)).toBeNull()
  })
  test('a tick names the date a todo is on, its deadline or else its start, and a stale one says where it is', () => {
    expect(occurrenceOf({ start: '2026-11-10', deadline: '2026-11-15' })).toBe('2026-11-15')
    expect(occurrenceOf({ start: '2026-11-10', deadline: null })).toBe('2026-11-10')
    expect(occurrenceOf({ start: null, deadline: null })).toBeNull()
    expect(otherOccurrence('2026-12-15')).toBe('the todo is on 2026-12-15 now, not on the date this tick was for')
    expect(otherOccurrence(null)).toBe('the todo has no date now, not the date this tick was for')
  })
})
test('a stored date that no calendar has counts as no date, and its time goes with it', () => {
  const held = { start: '2026-02-30', startTime: '09:00', deadline: '2028-02-29', deadlineTime: '18:00' }
  expect(todoTimes(held)).toEqual({ ...held, start: null, startTime: null })
})
