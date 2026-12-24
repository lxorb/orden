import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeLocks } from './fake-locks'
import { leadSync } from '../src/lib/sync-client/src/lead'
import { heldForLife, holdIfFree, inTurn } from '../src/lib/platform/src/locks'
import { aloneHere } from '../src/lib/sync-client/src/budget'
import { oneWriteAt } from '../src/lib/platform/src/windows'
import { loadSlots } from '../src/lib/session/src/api'

const { takeSlot } = await loadSlots()
const denied = () => new DOMException('denied', 'SecurityError')
const BROKEN = {
  missing: undefined,
  refusing: { request: () => Promise.reject(denied()), query: () => Promise.reject(denied()) },
  throwing: {
    request: () => {
      throw denied()
    },
    query: () => Promise.resolve({ held: [], pending: [] }),
  },
}
function late(by: number, locks: LockManager): LockManager {
  const request = async (...asked: Parameters<LockManager['request']>) => {
    await new Promise((later) => setTimeout(later, by))
    return locks.request(...asked)
  }
  return { request, query: () => locks.query() } as unknown as LockManager
}
const using = (locks: unknown) => vi.stubGlobal('navigator', { locks })
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
test.each(Object.entries(BROKEN))(
  'with locks %s a window still claims, leads and writes, each once',
  async (_, locks) => {
    using(locks)
    const ran: string[] = []
    const runs = (name: string) => () => Promise.resolve(void ran.push(name))
    heldForLife('orden:test', () => (ran.push('life'), new Promise<void>(() => undefined)))
    const all = Promise.all([
      holdIfFree('orden:test'),
      takeSlot(),
      leadSync(),
      aloneHere(),
      inTurn(() => 'orden:internal:space', runs('index'), 10_000),
      ...Array.from({ length: 8 }, (_file, at) => oneWriteAt(`/${at}.md`, runs(`${at}`))),
    ])
    await vi.advanceTimersByTimeAsync(10_000)
    const [claimed, slot, lead, alone] = await all
    expect([typeof claimed, slot, typeof lead?.release, typeof alone]).toEqual(['function', 0, 'function', 'boolean'])
    expect(ran.sort()).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', 'index', 'life'])
    lead?.release()
  },
)
test.each([0, 2_500, 60_000])(
  'of two windows whose locks answer after %i ms, only the one that holds the lock leads, claims, runs and writes',
  async (by) => {
    const locks = fakeLocks()
    const did: string[] = []
    let writing = 0
    const opened = [0, 1].map((window) => {
      using(late(by, locks))
      const lead = leadSync()
      heldForLife('orden:life', () => (did.push(`${window} lives`), new Promise<void>(() => undefined)))
      const claim = holdIfFree('orden:claim')
      const wrote = oneWriteAt('/a.md', async () => {
        writing += 1
        expect(writing).toBe(1)
        await new Promise((later) => setTimeout(later, 10))
        writing -= 1
      })
      void lead.then(() => did.push(`${window} leads`))
      void claim.then((release) => release && did.push(`${window} claims`))
      return { lead, wrote }
    })
    await vi.advanceTimersByTimeAsync(3 * by + 1_000)
    expect(did.sort()).toEqual(['0 claims', '0 leads', '0 lives'])
    await Promise.all(opened.map((one) => one.wrote))
    const first = await opened[0]?.lead
    first?.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(did).toContain('1 leads')
  },
)
test('a window that gives up its lead while the locks have not answered gives up at once', async () => {
  using(late(60_000, fakeLocks()))
  const giving = new AbortController()
  const lead = leadSync(giving.signal)
  giving.abort()
  expect([await lead, await leadSync(giving.signal)]).toEqual([null, null])
})
test('a name one window holds is not free to the next until it lets go, and a turn that throws is over', async () => {
  using(fakeLocks())
  const first = await holdIfFree('orden:claim:/s/Plan.md')
  expect(await holdIfFree('orden:claim:/s/Plan.md')).toBeNull()
  expect(await holdIfFree('orden:claim:/s/Other.md')).toBeTypeOf('function')
  first?.()
  await vi.advanceTimersByTimeAsync(0)
  expect(await holdIfFree('orden:claim:/s/Plan.md')).toBeTypeOf('function')
  const throws = () => {
    throw new Error('refused')
  }
  await expect(oneWriteAt('/a.md', throws)).rejects.toThrow('refused')
  expect(await oneWriteAt('/a.md', () => Promise.resolve('next'))).toBe('next')
})
test('two spellings of one file are one turn', async () => {
  const locks = fakeLocks()
  const request = vi.spyOn(locks, 'request')
  using(locks)
  for (const path of ['/s/a.md', '/s//a.md']) await oneWriteAt(path, () => Promise.resolve())
  const names = request.mock.calls.map(([name]) => name).filter((name) => name.startsWith('orden:file:'))
  expect([names.length, new Set(names).size]).toEqual([2, 1])
})
test('a request the locks refuse leaves nobody leading and ends the turn', async () => {
  const gone = () => Promise.reject(new DOMException('the page is gone', 'InvalidStateError'))
  using({ request: gone, query: gone })
  const run = vi.fn(() => Promise.resolve())
  heldForLife('orden:life', run)
  expect(await leadSync()).toBeNull()
  await expect(holdIfFree('orden:claim')).rejects.toThrow('gone')
  await expect(oneWriteAt('/a.md', run)).rejects.toThrow('did not answer')
  expect(run).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})
