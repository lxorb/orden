import { expect, test } from 'vitest'
import { daysAfter } from './days'
import { besideOf, KeptMinutes } from './minutes-kept'

const day = new Date(2026, 10, 25).getTime()
const minute = (at: number) => ({ at, active: 60, samples: 12, lid: false, locked: false })
test('a day or a week is read ahead on both sides, so stepping to the next one is drawn at once', () => {
  expect(besideOf(day, daysAfter(day, 1))).toEqual([
    [daysAfter(day, -1), day],
    [daysAfter(day, 1), daysAfter(day, 2)],
  ])
  expect(besideOf(day, daysAfter(day, 7))).toEqual([
    [daysAfter(day, -7), day],
    [daysAfter(day, 7), daysAfter(day, 14)],
  ])
  expect(besideOf(day, daysAfter(day, 31))).toEqual([])
})
test('a day across a clock change is still one day ahead and behind', () => {
  const before = new Date(2026, 2, 28).getTime()
  const [back, ahead] = besideOf(before, daysAfter(before, 1))
  expect(back?.[1]).toBe(before)
  expect(ahead?.[0]).toBe(daysAfter(before, 1))
})
test('minutes read are kept for their own range only, the oldest let go first', () => {
  const kept = new KeptMinutes(2)
  kept.put(day, daysAfter(day, 1), [minute(day)])
  expect(kept.of(day, daysAfter(day, 1))).toEqual([minute(day)])
  expect(kept.of(day, daysAfter(day, 2))).toBeNull()
  kept.put(daysAfter(day, 1), daysAfter(day, 2), [])
  kept.of(day, daysAfter(day, 1))
  kept.put(daysAfter(day, 2), daysAfter(day, 3), [])
  expect(kept.of(day, daysAfter(day, 1))).toBeNull()
  expect(kept.of(daysAfter(day, 2), daysAfter(day, 3))).toEqual([])
})
