import { expect, test } from 'vitest'
import { LINK_WAITS, passing, pollDelay, ROOM_WAITS, waitBefore } from './backoff'

const SECOND = 1000
test('syncing looks less often the longer nothing changes, and far less often out of sight', () => {
  expect([0, 1, 2, 3, 99].map((quiet) => pollDelay(quiet, false) / SECOND)).toEqual([20, 40, 80, 120, 120])
  expect([pollDelay(0, true), pollDelay(99, true)]).toEqual([20 * SECOND, 600 * SECOND])
})
test.each<[number, ...Parameters<typeof waitBefore>]>([
  [400, ROOM_WAITS, 1, false, 0.5],
  [800, ROOM_WAITS, 2, false, 0.5],
  [20 * SECOND, ROOM_WAITS, 5000, false, 0.5],
  [20 * SECOND, ROOM_WAITS, 5000, true, 0.5],
  [280, ROOM_WAITS, 1, false, 0],
  [520, ROOM_WAITS, 1, true, 1],
  [250, LINK_WAITS, 0, false, 0.5],
  [4 * SECOND, LINK_WAITS, 5, false, 0.5],
  [5 * SECOND, LINK_WAITS, 5000, false, 0.5],
  [20 * SECOND, LINK_WAITS, 5000, true, 0.5],
])('waits %j before a try: %j', (expected, ...args) => {
  expect(waitBefore(...args)).toBe(expected)
})
test('only what a server may recover from is asked again', () => {
  expect([400, 401, 404, 408, 425, 429, 500, 503].filter(passing)).toEqual([408, 425, 429, 500, 503])
})
