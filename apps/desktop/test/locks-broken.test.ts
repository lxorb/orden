import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeLocks } from './fake-locks'
import { leadSync } from '../src/lib/sync-client/src/lead'
import { heldForLife, holdIfFree, ifFree, inTurn, locksWork } from '../src/lib/platform/src/locks'
import { aloneHere } from '../src/lib/sync-client/src/budget'
import { oneWriteAt } from '../src/lib/platform/src/windows'
import { loadSlots } from '../src/lib/session/src/api'

const { takeSlot } = await loadSlots()
const denied = () => new DOMException('denied', 'SecurityError')
const hangs = () => new Promise(() => undefined)
const BROKEN = {
  missing: undefined,
  refusing: { request: () => Promise.reject(denied()), query: () => Promise.reject(denied()) },
  throwing: {
    request: () => {
      throw denied()
    },
    query: () => Promise.resolve({ held: [], pending: [] }),
  },
  hanging: { request: hangs, query: hangs },
}
type Run = (lock: unknown) => unknown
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
test('locks that never answer hold up many files once, not each', async () => {
  using({ request: hangs })
  let wrote = 0
  const all = (async () => {
    for (let one = 0; one < 8; one += 1) await oneWriteAt(`/slow-${one}.md`, () => Promise.resolve((wrote += 1)))
  })()
  await vi.advanceTimersByTimeAsync(4_000)
  expect(wrote).toBe(8)
  await all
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
test('a main thread busy past the timer does not make working locks look broken for good', async () => {
  const slow = (late: number) =>
    ({
      request: (_name: string, ...rest: unknown[]) =>
        new Promise((resolve) => setTimeout(() => resolve((rest.at(-1) as Run)({})), late)),
    }) as unknown as LockManager
  const works = locksWork(slow(2_001))
  const free = ifFree(slow(2_001), 'orden:window:1', () => Promise.resolve())
  await vi.advanceTimersByTimeAsync(5_000)
  expect([await works, await free]).toEqual([true, 'held'])
  localStorage.removeItem('orden:locks-answered')
  const slower = slow(4_000)
  const looked = locksWork(slower)
  await vi.advanceTimersByTimeAsync(2_500)
  expect(await looked).toBe(false)
  await vi.advanceTimersByTimeAsync(2_000)
  expect(await locksWork(slower)).toBe(true)
  const hub = slow(4_000)
  using(hub)
  const requested = vi.spyOn(hub, 'request')
  const run = vi.fn(() => new Promise<void>(() => undefined))
  heldForLife('orden:hub', run)
  await vi.advanceTimersByTimeAsync(3_000)
  expect(run).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(10_000)
  expect(requested.mock.calls.map(([name]) => name)).toContain('orden:hub')
})
