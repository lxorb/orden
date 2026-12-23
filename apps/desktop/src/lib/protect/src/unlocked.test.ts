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
describe('locking the windows of a device', () => {
  let minutes = 5
  let locked: string[] = []
  const windows = new Set<EventTarget>()
  class Between extends EventTarget {
    constructor() {
      super()
      windows.add(this)
    }
    postMessage(data: unknown) {
      for (const one of windows) if (one !== this) one.dispatchEvent(new MessageEvent('message', { data }))
    }
  }
  const windowOf = (name: string) => {
    const relock = new Relock(
      'locks',
      () => minutes,
      () => locked.push(name),
    )
    relock.opened()
    return relock
  }
  beforeEach(() => {
    minutes = 5
    locked = []
    windows.clear()
    vi.stubGlobal('BroadcastChannel', Between)
  })
  afterEach(() => vi.unstubAllGlobals())
  test('comes to all of them once none was in front for the minutes chosen', () => {
    const one = windowOf('one')
    const other = windowOf('other')
    other.moved(false)
    later(60 * MINUTE)
    expect(locked).toEqual([])
    one.moved(false)
    later(5 * MINUTE - 1)
    expect(locked).toEqual([])
    later(1)
    expect(locked.sort()).toEqual(['one', 'other'])
  })
  test('comes to all of them when one is locked by hand', () => {
    windowOf('one').lock()
    expect(locked).toEqual(['one'])
    locked = []
    windowOf('two')
    windowOf('three').lock()
    expect(locked.sort()).toEqual(['three', 'two'])
  })
  test('comes on waking, to a window in front too, when the device slept', () => {
    const one = windowOf('one')
    vi.setSystemTime(Date.now() + 5 * MINUTE)
    one.moved(true)
    expect(locked).toEqual(['one'])
    one.opened()
    vi.setSystemTime(Date.now() + 5 * MINUTE)
    later(MINUTE)
    expect(locked).toEqual(['one', 'one'])
  })
  test('never comes at 0', () => {
    minutes = 0
    windowOf('one').moved(false)
    later(24 * 60 * MINUTE)
    expect(locked).toEqual([])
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
