import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { ifFree, inTurn, locksWork } from './locks'

type Run = (lock: Lock | null) => unknown
function browser(late = 0) {
  const held = new Map<string, number>()
  const waiting: { name: string; window: number; grant: () => void }[] = []
  const next = () => {
    for (const one of [...waiting]) {
      if (held.has(one.name)) continue
      waiting.splice(waiting.indexOf(one), 1)
      one.grant()
    }
  }
  const as = (window: number): LockManager => {
    const manager = {
      request: async (name: string, ...rest: unknown[]): Promise<unknown> => {
        const run = rest.at(-1) as Run
        const options = (rest.length > 1 ? rest[0] : {}) as LockOptions
        if (late) await new Promise((later) => setTimeout(later, late))
        if (options.ifAvailable && held.has(name)) return run(null)
        return new Promise<unknown>((resolve, reject) => {
          waiting.push({
            name,
            window,
            grant: () => {
              held.set(name, window)
              Promise.resolve(run({ name } as Lock))
                .then(resolve, reject)
                .finally(() => {
                  held.delete(name)
                  next()
                })
            },
          })
          next()
        })
      },
      query: () => Promise.resolve({ held: [...held.keys()].map((name) => ({ name })), pending: [] }),
    }
    return manager
  }
  return { as }
}
const using = (locks: LockManager) => vi.stubGlobal('navigator', { locks })
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', memoryStorage())
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
test('a file another window holds past the patience is waited for, never written at once', async () => {
  const one = browser()
  using(one.as(2))
  let release: () => void = () => undefined
  const holding = new Promise<void>((done) => (release = done))
  const theirs = one.as(1).request('orden:file:a', () => holding)
  const ran: string[] = []
  const mine = inTurn(
    () => 'orden:file:a',
    async () => void ran.push('here'),
    3_000,
  )
  await vi.advanceTimersByTimeAsync(60_000)
  expect(ran).toEqual([])
  release()
  await theirs
  await mine
  expect(ran).toEqual(['here'])
})
test('a turn this window itself holds past the patience still goes on', async () => {
  using(browser().as(1))
  const ran: string[] = []
  const outer = inTurn(
    () => 'orden:file:b',
    () =>
      inTurn(
        () => 'orden:file:b',
        async () => void ran.push('inner'),
        3_000,
      ),
    3_000,
  )
  await vi.advanceTimersByTimeAsync(3_100)
  await outer
  expect(ran).toEqual(['inner'])
})
test('a window whose locks are slow, where locks answered before, waits for them', async () => {
  await locksWork(browser().as(1))
  const slow = browser(5_000).as(2)
  const works = locksWork(slow)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await works).toBe(true)
  let release: () => void = () => undefined
  const holding = new Promise<void>((done) => (release = done))
  void slow.request('orden:lead', () => holding)
  await vi.advanceTimersByTimeAsync(6_000)
  const asked = ifFree(slow, 'orden:lead', () => Promise.resolve())
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await asked).toBe('taken')
  release()
})
test('locks that never answered anywhere still count as broken in time', async () => {
  const hung = { request: () => new Promise<never>(() => undefined) } as unknown as LockManager
  const works = locksWork(hung)
  await vi.advanceTimersByTimeAsync(3_000)
  expect(await works).toBe(false)
})
