// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { crate, crateStore } from './memory-crate'
import { locksOf } from '../test/window-pair'
vi.mock('./store', (original) => crateStore(original as never))
async function aWindow() {
  vi.resetModules()
  await import('../../sync-ports')
  const { runner } = await import('./runner.svelte')
  const { account } = await import('../../accounts/src/account.svelte')
  return { runner, account }
}
type Window = Awaited<ReturnType<typeof aWindow>>
function signIn(one: Window) {
  Object.assign(one.account, { user: { id: 'u1' } })
  return Promise.all([one.runner.dropLocal(), one.runner.start()])
}
async function signOut(one: Window) {
  Object.assign(one.account, { user: null })
  await one.runner.signedOut('u1')
  void one.runner.startLocal()
}
const holding = (who: string) => vi.waitFor(() => expect(crate.held?.account).toBe(who))
beforeEach(() => {
  crate.reset()
  Object.defineProperty(navigator, 'locks', { value: locksOf().manager, configurable: true })
})
describe('two windows on one crate store', () => {
  async function two() {
    const a = await aWindow()
    await a.runner.startLocal()
    const b = await aWindow()
    void b.runner.startLocal()
    return [a, b] as const
  }
  test('signed out, one window keeps the engine, and the next takes it when it goes', async () => {
    const [a] = await two()
    await a.runner.stop()
    await holding('local')
    expect(crate.log).toEqual(['open local', 'close local', 'open local'])
  })
  test.each(['with it', 'without it'])(
    'signing in first in the window %s moves the engine to the account there, and the other has it after',
    async (first) => {
      const [a, b] = await two()
      if (first === 'without it') void signIn(b)
      await signIn(a)
      if (first === 'with it') void signIn(b)
      expect(a.runner.engine).not.toBeNull()
      await a.runner.stop()
      await vi.waitFor(() => expect(b.runner.engine).not.toBeNull())
      expect(crate.log).toEqual(['open local', 'close local', 'forget local', 'open u1', 'close u1', 'open u1'])
    },
  )
  test.each(['with it', 'without it'])(
    'signing out first in the window %s leaves one engine kept signed out',
    async (first) => {
      const [a, b] = await two()
      void signIn(b)
      await signIn(a)
      crate.log.length = 0
      await Promise.all((first === 'with it' ? [a, b] : [b, a]).map(signOut))
      await holding('local')
      await Promise.all([a.runner.stop(), b.runner.stop()])
      expect(crate.log).toEqual(['close u1', 'forget u1', 'forget u1', 'open local', 'close local'])
    },
  )
})
