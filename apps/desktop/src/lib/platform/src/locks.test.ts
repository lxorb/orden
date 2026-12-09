import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { ifFree, inTurn, locksWork, type Turn } from './locks'

type Run = (lock: Lock | null) => unknown
interface Holding {
  window: number
  lost: (error: Error) => void
}
function browser(late = 0) {
  const held = new Map<string, Holding>()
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
          const grant = () => {
            const mine: Holding = { window, lost: reject }
            held.set(name, mine)
            Promise.resolve(run({ name } as Lock))
              .then(resolve, reject)
              .finally(() => {
                if (held.get(name) !== mine) return
                held.delete(name)
                next()
              })
          }
          if (options.steal) {
            held.get(name)?.lost(new DOMException('stolen', 'AbortError'))
            held.delete(name)
            grant()
            return
          }
          waiting.push({ name, window, grant })
          next()
        })
      },
      query: () =>
        Promise.resolve({
          held: [...held].map(([name, one]) => ({ name, clientId: String(one.window) })),
          pending: [],
        }),
    }
    return manager
  }
  return { as }
}
const lines = new Set<Line>()
class Line {
  onmessage: ((event: { data: unknown }) => void) | null = null
  stuck = false
  constructor(readonly name: string) {
    lines.add(this)
  }
  postMessage(data: unknown) {
    if (this.stuck) return
    for (const one of lines)
      if (one !== this && one.name === this.name) setTimeout(() => one.stuck || one.onmessage?.({ data }), 0)
  }
  close() {
    lines.delete(this)
  }
}
const others: Line[] = []
function elsewhere(answerAfter: number | null = 0) {
  const line = new Line('orden:turns')
  others.push(line)
  const window = {
    answerAfter,
    asked: 0,
  }
  line.onmessage = ({ data }) => {
    const ask = (data as { ask?: string }).ask
    if (typeof ask !== 'string') return
    window.asked += 1
    if (window.answerAfter !== null) setTimeout(() => line.postMessage({ alive: ask }), window.answerAfter)
  }
  return window
}
const using = (locks: LockManager) => vi.stubGlobal('navigator', { locks })
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('BroadcastChannel', Line)
})
afterEach(() => {
  for (const one of others.splice(0)) one.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
test('a file another window holds past the patience is waited for, never written at once', async () => {
  elsewhere()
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
const ours = () => [...lines].find((one) => !others.includes(one))
test('a file a stuck window holds is taken over in time, once', async () => {
  const one = browser()
  using(one.as(2))
  const theirs = one.as(1).request('orden:file:c', () => new Promise<never>(() => undefined))
  const taken = vi.fn()
  void theirs.catch(taken)
  const ran: string[] = []
  const mine = inTurn(
    () => 'orden:file:c',
    async () => void ran.push('here'),
    3_000,
  )
  await vi.advanceTimersByTimeAsync(3_000 + 14_000)
  expect(ran).toEqual([])
  await vi.advanceTimersByTimeAsync(5_000)
  await mine
  expect(ran).toEqual(['here'])
  expect(taken).toHaveBeenCalledOnce()
})
test('a slow window that still answers is never taken over', async () => {
  const slow = elsewhere(8_000)
  const one = browser()
  using(one.as(2))
  let release: () => void = () => undefined
  const theirs = one.as(1).request('orden:file:d', () => new Promise<void>((done) => (release = done)))
  const ran: string[] = []
  const mine = inTurn(
    () => 'orden:file:d',
    async () => void ran.push('here'),
    3_000,
  )
  await vi.advanceTimersByTimeAsync(300_000)
  expect(ran).toEqual([])
  expect(slow.asked).toBeGreaterThan(100)
  release()
  await theirs
  await mine
  expect(ran).toEqual(['here'])
})
test('of two windows waiting on a stuck one, one takes the turn at a time', async () => {
  const one = browser()
  void one
    .as(1)
    .request('orden:file:e', () => new Promise<never>(() => undefined))
    .catch(() => undefined)
  const running: string[] = []
  let most = 0
  const runs = (who: string) => async () => {
    running.push(who)
    most = Math.max(most, running.length)
    await new Promise((later) => setTimeout(later, 30_000))
    running.splice(running.indexOf(who), 1)
  }
  using(one.as(2))
  const first = inTurn(() => 'orden:file:e', runs('first'), 3_000)
  vi.resetModules()
  const second = await import('./locks')
  using(one.as(3))
  const next = second.inTurn(() => 'orden:file:e', runs('second'), 3_000)
  await vi.advanceTimersByTimeAsync(120_000)
  await Promise.all([first, next])
  expect(most).toBe(1)
})
test('a stuck window whose turn was taken learns it, and waits for its next turn', async () => {
  const one = browser()
  using(one.as(1))
  let theirs: Turn | null = null
  let resume: () => void = () => undefined
  const stale = inTurn(
    () => 'orden:file:f',
    async (turn) => {
      theirs = turn
      await new Promise<void>((done) => (resume = done))
    },
    3_000,
  )
  await vi.advanceTimersByTimeAsync(10)
  const line = ours()
  if (line) line.stuck = true
  vi.resetModules()
  const other = await import('./locks')
  using(one.as(2))
  const order: string[] = []
  let done: () => void = () => undefined
  const taking = other.inTurn(
    () => 'orden:file:f',
    async () => {
      order.push('taker')
      await new Promise<void>((finish) => (done = finish))
    },
    3_000,
  )
  await vi.advanceTimersByTimeAsync(30_000)
  expect(order).toEqual(['taker'])
  expect((theirs as Turn | null)?.lost).toBe(true)
  if (line) line.stuck = false
  resume()
  await stale
  using(one.as(1))
  const again = inTurn(
    () => 'orden:file:f',
    async () => void order.push('stuck again'),
    3_000,
  )
  await vi.advanceTimersByTimeAsync(60_000)
  expect(order).toEqual(['taker'])
  done()
  await taking
  await vi.advanceTimersByTimeAsync(10)
  await again
  expect(order).toEqual(['taker', 'stuck again'])
})
