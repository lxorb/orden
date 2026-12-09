import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { freed, ifFree, inTurn, locksWork } from './locks'

type Run = (lock: Lock | null) => unknown
interface Holding {
  window: number
  lost: (error: Error) => void
}
function browser(late = 0, tells = true) {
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
            if (tells) held.get(name)?.lost(new DOMException('stolen', 'AbortError'))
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
test('a turn this window itself holds is never taken from it while a turn inside waits out a long patience', async () => {
  using(browser().as(1))
  const ran: string[] = []
  const outer = inTurn(
    () => 'orden:file:h',
    async (turn) => {
      await inTurn(
        () => 'orden:file:h',
        async () => void ran.push('inner'),
        30_000,
      )
      return turn.write(() => 'outer wrote')
    },
    3_000,
  )
  await vi.advanceTimersByTimeAsync(31_000)
  expect(await outer).toBe('outer wrote')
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
test('a file a stuck window holds is taken over about 15 s into the wait, however long the patience, once', async () => {
  const one = browser()
  using(one.as(2))
  const theirs = one.as(1).request('orden:file:c', () => new Promise<never>(() => undefined))
  const taken = vi.fn()
  void theirs.catch(taken)
  const ran: string[] = []
  const mine = inTurn(
    () => 'orden:file:c',
    async () => void ran.push('here'),
    10_000,
  )
  await vi.advanceTimersByTimeAsync(14_000)
  expect(ran).toEqual([])
  await vi.advanceTimersByTimeAsync(4_000)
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
test.each([
  ['hears it', true],
  ['never hears it', false],
])(
  'a window stuck between its read and its write whose turn was taken, and %s, writes nothing stale and runs again in its next turn',
  async (_, tells) => {
    const one = browser(0, tells)
    using(one.as(1))
    let disk = 'base'
    let resume: () => void = () => undefined
    let runs = 0
    const stale = inTurn(
      () => 'orden:file:f',
      async (turn) => {
        runs += 1
        const read = disk
        if (runs === 1) await new Promise<void>((done) => (resume = done))
        await turn.write(() => (disk = `${read}+A`))
      },
      3_000,
    )
    await vi.advanceTimersByTimeAsync(10)
    const line = ours()
    if (line) line.stuck = true
    vi.resetModules()
    const other = await import('./locks')
    using(one.as(2))
    let done: () => void = () => undefined
    const taking = other.inTurn(
      () => 'orden:file:f',
      async (turn) => {
        const read = disk
        await turn.write(() => (disk = `${read}+B`))
        await new Promise<void>((finish) => (done = finish))
      },
      3_000,
    )
    await vi.advanceTimersByTimeAsync(30_000)
    expect(disk).toBe('base+B')
    if (line) line.stuck = false
    using(one.as(1))
    resume()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(disk).toBe('base+B')
    done()
    await taking
    await vi.advanceTimersByTimeAsync(10)
    await stale
    expect(disk).toBe('base+B+A')
    expect(runs).toBe(2)
  },
)
test('a window that holds a turn writes in it', async () => {
  using(browser().as(1))
  expect(
    await inTurn(
      () => 'orden:file:g',
      (turn) => turn.write(() => 'written'),
      3_000,
    ),
  ).toBe('written')
})
test('the end of an answer another window holds is waited for while it answers, and taken from it once it is stuck', async () => {
  const one = browser()
  const live = elsewhere()
  let release: () => void = () => undefined
  const theirs = one.as(1).request('orden-ai-answer:t', () => new Promise<void>((done) => (release = done)))
  const taken = vi.fn()
  void theirs.catch(taken)
  using(one.as(2))
  const over = vi.fn()
  void freed('orden-ai-answer:t').then(over)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(over).not.toHaveBeenCalled()
  live.answerAfter = null
  await vi.advanceTimersByTimeAsync(14_000)
  expect(over).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(over).toHaveBeenCalledOnce()
  expect(taken).toHaveBeenCalledOnce()
  release()
})
test('the end of an answer is heard once its window lets go', async () => {
  const one = browser()
  elsewhere()
  let release: () => void = () => undefined
  void one.as(1).request('orden-ai-answer:u', () => new Promise<void>((done) => (release = done)))
  using(one.as(2))
  const over = vi.fn()
  void freed('orden-ai-answer:u').then(over)
  await vi.advanceTimersByTimeAsync(5_000)
  expect(over).not.toHaveBeenCalled()
  release()
  await vi.advanceTimersByTimeAsync(2_000)
  expect(over).toHaveBeenCalledOnce()
})
