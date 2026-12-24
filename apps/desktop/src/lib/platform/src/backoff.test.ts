import { expect, test } from 'vitest'
import { linkDelay, passing, pollDelay, roomDelay } from './backoff'

const SECOND = 1000
test('syncing looks less often the longer nothing changes, and far less often out of sight', () => {
  expect([0, 1, 2, 3, 99].map((quiet) => pollDelay(quiet, false) / SECOND)).toEqual([20, 40, 80, 120, 120])
  expect([pollDelay(0, true), pollDelay(99, true)]).toEqual([20 * SECOND, 600 * SECOND])
})
test('a room is tried again after twice the wait each time, up to 20 seconds, spread so that not all come at once', () => {
  expect([0, 1, 2, 3, 20, 5000].map((tries) => roomDelay(tries, 0.5))).toEqual([400, 400, 800, 1600, 20_000, 20_000])
  expect([roomDelay(1, 0), roomDelay(1, 1)]).toEqual([280, 520])
})
test('an online terminal is tried again sooner, within 5 seconds in sight and as a room out of it', () => {
  expect([1, 2, 3, 6, 5000].map((tries) => linkDelay(tries, false, 0.5))).toEqual([250, 500, 1000, 5000, 5000])
  expect(linkDelay(5000, true, 0.5)).toBe(20 * SECOND)
})
test('only what a server may recover from is asked again', () => {
  expect([400, 401, 404, 408, 425, 429, 500, 503].filter(passing)).toEqual([408, 425, 429, 500, 503])
})
