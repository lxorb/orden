import '../../sync-ports'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { comesBack, goesAway } from '../../../../test/away'
import { elapse } from '../../../../test/effects/settle'

vi.mock('../../platform/src/api', async (original) =>
  (await import('../../../../test/away')).awayFrom(await original<typeof import('../../platform/src/api')>()),
)
const { memoryStorage } = await import('../../../../test/disk')
vi.stubGlobal('localStorage', memoryStorage())
const { runner } = await import('./runner.svelte')
const { written } = await import('../../parting/src/api')
const { account } = await import('../../accounts/src/api')
const unsent = new Set<string>()
function engineOwing(...owed: string[]) {
  unsent.clear()
  for (const id of owed) unsent.add(id)
  const said: string[] = []
  runner.runs({
    core: {
      spaces: new Map([
        ['s1', { id: 's1', outbox: [], entries: new Map() }],
        ['s2', { id: 's2', outbox: [], entries: new Map() }],
      ]),
      touched: new Set(),
      store: { close: () => Promise.resolve() },
    },
    stop: () => undefined,
    waiting: (id: string) => unsent.has(id),
    flush: () => Promise.resolve(void said.push('flush')),
    quit: () => Promise.resolve(void said.push('quit')),
    pass: (id: string) => {
      said.push(`pass ${id}`)
      unsent.delete(id)
      return Promise.resolve({ pulled: 0, pushed: 1, finished: true, full: false })
    },
  } as never)
  return said
}
afterEach(async () => {
  await runner.stop()
})
describe('a window that goes, or hides, right after a write (#2269)', () => {
  test('sends what is still unsent before the engine quits', async () => {
    const said = engineOwing('s2')
    runner.parting()
    await written()
    expect(said).toEqual(['flush', 'pass s2', 'quit'])
  })
  test('hiding sends what is unsent at once, not after the nudge', async () => {
    const said = engineOwing('s1')
    runner.flushing()
    await written()
    expect(said).toEqual(['flush', 'pass s1'])
  })
  test('with nothing unsent asks the account nothing', async () => {
    const said = engineOwing()
    runner.parting()
    await written()
    expect(said).toEqual(['flush', 'quit'])
  })
})
describe('sync on a phone with the app in the background', () => {
  afterEach(() => {
    comesBack()
    vi.useRealTimers()
  })
  function failing(...owed: string[]) {
    vi.useFakeTimers()
    engineOwing(...owed)
    return vi.spyOn(runner, 'kick').mockClear()
  }
  test('sends what was written as the app left, after the nudge', async () => {
    const passes = failing()
    runner.nudge()
    goesAway()
    await elapse(2_000)
    expect(passes).toHaveBeenCalledOnce()
  })
  test('tries again to send what the account did not take, less and less often, and rests once it is sent', async () => {
    const passes = failing('s1')
    runner.kick()
    goesAway()
    await elapse(60_000)
    const tried = passes.mock.calls.length
    expect(tried).toBeGreaterThan(4)
    expect(tried).toBeLessThan(10)
    unsent.clear()
    await elapse(60 * 60_000)
    expect(passes).toHaveBeenCalledTimes(tried)
  })
  test('passes for a space name the account has not heard, and rests once it has', async () => {
    const passes = failing()
    account.user = { id: 'u1' } as never
    localStorage.setItem('orden:space-names-owed', JSON.stringify({ u1: { s1: 'Plans' } }))
    runner.kick()
    goesAway()
    await elapse(60 * 60_000)
    const tried = passes.mock.calls.length
    expect(tried).toBeGreaterThan(1)
    localStorage.clear()
    await elapse(60 * 60_000)
    expect(passes).toHaveBeenCalledTimes(tried)
    account.user = null
  })
  test('with nothing written makes no pass until the app is back', async () => {
    const passes = failing()
    runner.kick()
    goesAway()
    await elapse(60 * 60_000)
    expect(passes).toHaveBeenCalledOnce()
    comesBack()
    await elapse(0)
    expect(passes).toHaveBeenCalledTimes(2)
  })
})
