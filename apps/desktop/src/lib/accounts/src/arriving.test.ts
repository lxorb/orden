import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { arriving } from './arriving.svelte'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  arriving.settled()
  vi.useRealTimers()
})
test('the way out of a sign-in that is waited for is offered after a while, and goes with it', () => {
  arriving.begin()
  vi.advanceTimersByTime(5000)
  expect([arriving.showing, arriving.stuck]).toEqual([true, false])
  vi.advanceTimersByTime(1000)
  expect([arriving.showing, arriving.stuck]).toEqual([true, true])
  arriving.settled()
  expect([arriving.showing, arriving.stuck]).toEqual([false, false])
  arriving.begin()
  arriving.settled()
  vi.advanceTimersByTime(60_000)
  expect([arriving.showing, arriving.stuck]).toEqual([false, false])
})
