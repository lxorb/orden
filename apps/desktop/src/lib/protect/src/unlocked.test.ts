import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Lock } from './protection.svelte'
import { Relock, unlocks } from './unlocked.svelte'

const NOTE: Lock = { root: '/space', key: 'Plans.md', way: 'password' }
const FOLDER: Lock = { root: '/space', key: 'Inside', way: 'device' }
const MINUTE = 60_000
const later = (time: number) => vi.advanceTimersByTime(time)
beforeEach(() => {
  vi.useFakeTimers()
  unlocks.lockAll()
})
afterEach(() => vi.useRealTimers())
describe('a lock', () => {
  test('is shut until it is opened', () => {
    expect(unlocks.shut([NOTE])).toBe(true)
    unlocks.unlock([NOTE])
    expect(unlocks.shut([NOTE])).toBe(false)
  })
  test('in front of a path keeps it shut while any one of them is', () => {
    unlocks.unlock([NOTE])
    expect(unlocks.shut([NOTE, FOLDER])).toBe(true)
  })
  test('closes on its own, or with every other', () => {
    unlocks.unlock([NOTE, FOLDER])
    unlocks.close([NOTE])
    expect(unlocks.shut([NOTE])).toBe(true)
    expect(unlocks.shut([FOLDER])).toBe(false)
    unlocks.lockAll()
    expect(unlocks.any).toBe(false)
  })
  test('follows its path when that is renamed', () => {
    unlocks.unlock([FOLDER])
    unlocks.moved('/space/Inside', '/space/Moved', '/space')
    expect(unlocks.shut([{ ...FOLDER, key: 'Moved' }])).toBe(false)
  })
  test('let to agents stays let to them when its path or its space is renamed', () => {
    unlocks.unlock([FOLDER])
    unlocks.letAgents([FOLDER], true)
    unlocks.moved('/space/Inside', '/space/Moved', '/space')
    const moved = { ...FOLDER, key: 'Moved' }
    expect(unlocks.agentsMay([moved])).toBe(true)
    unlocks.spaceMoved('/space', '/renamed')
    expect(unlocks.agentsMay([{ ...moved, root: '/renamed' }])).toBe(true)
  })
})
describe('locking after time away', () => {
  let minutes = 10
  let locked = 0
  let relock: Relock
  beforeEach(() => {
    locked = 0
    relock = new Relock(
      () => minutes,
      () => locked++,
    )
  })
  test('comes once the minutes chosen when leaving have passed, counted from the last time', () => {
    minutes = 2
    relock.away()
    later(MINUTE)
    relock.away()
    later(2 * MINUTE - 1)
    expect(locked).toBe(0)
    later(1)
    expect(locked).toBe(1)
  })
  test('does not come for a reader back in time, whatever is chosen then', () => {
    minutes = 5
    relock.away()
    later(4 * MINUTE)
    relock.back()
    minutes = 1
    relock.rearm()
    later(10 * MINUTE)
    expect(locked).toBe(0)
  })
  test('comes on return, or on leaving once more, when the device slept and its timers with it', () => {
    minutes = 5
    relock.away()
    vi.setSystemTime(Date.now() + 5 * MINUTE)
    expect(locked).toBe(0)
    relock.back()
    expect(locked).toBe(1)
    relock.away()
    vi.setSystemTime(Date.now() + 5 * MINUTE)
    relock.away()
    expect(locked).toBe(2)
  })
  test('never comes at 0, until another time is chosen while away', () => {
    minutes = 0
    relock.away()
    later(24 * 60 * MINUTE)
    expect(locked).toBe(0)
    minutes = 1
    relock.rearm()
    later(MINUTE)
    expect(locked).toBe(1)
  })
})
describe('a proof of who reads', () => {
  test('opens every other lock without asking for five minutes', () => {
    unlocks.unlock([NOTE])
    later(5 * MINUTE - 1)
    expect(unlocks.stillProven([FOLDER])).toBe(true)
    expect(unlocks.shut([FOLDER])).toBe(false)
  })
  test('asks again once the minutes are over, while what it opened stays open', () => {
    unlocks.unlock([NOTE])
    later(5 * MINUTE)
    expect(unlocks.stillProven([FOLDER])).toBe(false)
    expect(unlocks.shut([FOLDER])).toBe(true)
    expect(unlocks.shut([NOTE])).toBe(false)
  })
  test('ends when everything locks', () => {
    unlocks.unlock([NOTE])
    unlocks.lockAll()
    expect(unlocks.stillProven([FOLDER])).toBe(false)
  })
  test('ends when one lock is shut by hand', () => {
    unlocks.unlock([NOTE])
    unlocks.close([NOTE])
    expect(unlocks.stillProven([FOLDER])).toBe(false)
    expect(unlocks.stillProven([NOTE])).toBe(false)
  })
})
describe('agents', () => {
  test('read nothing protected until it is open and the reader lets them', () => {
    expect(unlocks.agentsMay([NOTE])).toBe(false)
    unlocks.letAgents([NOTE], true)
    expect(unlocks.agentsMay([NOTE])).toBe(false)
    unlocks.unlock([NOTE])
    expect(unlocks.agentsMay([NOTE])).toBe(false)
    unlocks.letAgents([NOTE], true)
    expect(unlocks.agentsMay([NOTE])).toBe(true)
  })
  test('lose what they were let read as soon as it locks again', () => {
    unlocks.unlock([NOTE])
    unlocks.letAgents([NOTE], true)
    unlocks.lockAll()
    unlocks.unlock([NOTE])
    expect(unlocks.agentsMay([NOTE])).toBe(false)
  })
})
