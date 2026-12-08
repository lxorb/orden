import { afterEach, expect, test, vi } from 'vitest'
import { chooseWeekStart, weekStart } from '../src/api'
import { weekStartIn, weekStartOf } from '../src/week.svelte'

afterEach(() => {
  vi.unstubAllGlobals()
  chooseWeekStart(null)
})
test('a week starts where the system’s region starts it', () => {
  expect([weekStartIn('en-CH'), weekStartIn('en-US'), weekStartIn('en-EG')]).toEqual([1, 0, 6])
  vi.stubGlobal('__ORDEN_REGION__', 'de-CH')
  expect(weekStart()).toBe(1)
  vi.stubGlobal('__ORDEN_REGION__', 'en-US')
  expect(weekStart()).toBe(0)
})
test('unless a day is chosen, and the system’s again after', () => {
  vi.stubGlobal('__ORDEN_REGION__', 'en-US')
  chooseWeekStart(1)
  expect(weekStart()).toBe(1)
  chooseWeekStart(0)
  expect(weekStart()).toBe(0)
  vi.stubGlobal('__ORDEN_REGION__', 'de-CH')
  expect(weekStart()).toBe(0)
  chooseWeekStart(null)
  expect(weekStart()).toBe(1)
})
test('only the days offered and the system are a choice', () => {
  expect([0, 1, 6, null, 3, '1', undefined].map(weekStartOf)).toEqual([0, 1, 6, null, undefined, undefined, undefined])
})
