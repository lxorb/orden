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
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('a lock', () => {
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
  let deaf = false
  let locked: string[] = []
  const windows = new Map<object, () => unknown>()
  const windowOf = (name: string) => {
    const line = {
      ring: () => {
        for (const [other, read] of deaf ? [] : windows) if (other !== line) read()
      },
      reads: (_bell: string, read: () => unknown) => {
        windows.set(line, read)
        return () => undefined
      },
    }
    const relock = new Relock(
      'orden:protect-lock',
      () => minutes,
      () => locked.push(name),
      line,
    )
    relock.opened()
    return relock
  }
  beforeEach(() => {
    minutes = 5
    deaf = false
    locked = []
    windows.clear()
    localStorage.clear()
  })
  test('holds whatever bells are lost: open in a window is only what was opened there after it was last locked anywhere', () => {
    let state = 11
    const below = (most: number) => (state = (state * 48_271) % 2_147_483_647) % most
    const names = ['', 'Plan.md', 'Diary.md']
    for (let round = 0; round < 100; round += 1) {
      localStorage.clear()
      windows.clear()
      const all = ['one', 'two', 'three'].map(windowOf)
      const open = all.map(() => new Set(['']))
      for (let step = 0; step < 40; step += 1) {
        const at = below(all.length)
        const name = names[below(names.length)]!
        deaf = below(2) > 0
        const doing = below(5)
        if (doing < 2) {
          all[at]?.opened([name])
          open[at]?.add(name)
        } else if (doing < 4) {
          all[at]?.lock([name])
          for (const held of open) held.delete(name)
        } else for (const read of windows.values()) read()
        expect(all.map((one) => one.open.sort())).toEqual(open.map((held) => [...held].sort()))
      }
    }
  })
  test('is seen at the next look of a window that heard no bell', () => {
    const one = windowOf('one')
    windowOf('other')
    deaf = true
    one.lock()
    expect(locked).toEqual(['one'])
    for (const read of windows.values()) read()
    expect(locked.sort()).toEqual(['one', 'other'])
  })
  test('comes from a window that has nothing open itself', () => {
    const [one, other] = [windowOf('one'), windowOf('other')]
    one.lock()
    other.opened()
    deaf = true
    one.lock()
    expect(other.stands()).toBe(false)
  })
  test('comes to a window that opened while the storage was full, by the bell alone', () => {
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const [one, other] = [windowOf('one'), windowOf('other')]
    expect([one.stands(), other.stands()]).toEqual([true, true])
    one.lock()
    expect(locked.sort()).toEqual(['one', 'other'])
    full.mockRestore()
  })
  test('one lock is locked under the name it had and the one it has now', () => {
    const [one, other] = [windowOf('one'), windowOf('other')]
    for (const each of [one, other]) each.opened(['Plan.md', 'Diary.md'])
    deaf = true
    one.renamed((lock) => (lock === 'Plan.md' ? 'Goal.md' : lock))
    expect([one.stands('Goal.md'), other.stands('Plan.md')]).toEqual([true, true])
    one.lock(['Goal.md'])
    other.renamed((lock) => (lock === 'Plan.md' ? 'Goal.md' : lock))
    expect([other.stands('Goal.md'), other.stands('Diary.md'), one.stands('Diary.md')]).toEqual([false, true, true])
  })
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
  test('comes no later for a clock set back while no window was in front', () => {
    for (const back of [2 * MINUTE, 24 * 60 * MINUTE]) {
      locked = []
      windowOf('one').moved(false)
      later(MINUTE)
      vi.setSystemTime(Date.now() - back)
      later(4 * MINUTE)
      expect(locked).toEqual(['one'])
    }
  })
  test('comes in time to a window that heard of the last look before the clock was set back', () => {
    const page = new EventTarget()
    vi.stubGlobal('window', page)
    windowOf('one').moved(false)
    later(4 * MINUTE)
    localStorage.setItem('orden:protect-lock-seen', String(Date.now()))
    page.dispatchEvent(Object.assign(new Event('storage'), { key: 'orden:protect-lock-seen' }))
    vi.setSystemTime(Date.now() - 4 * MINUTE)
    later(5 * MINUTE - 1)
    expect(locked).toEqual([])
    later(1)
    expect(locked).toEqual(['one'])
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
