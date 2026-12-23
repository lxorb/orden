// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { crate, crateStore } from './memory-crate'
import { locksOf } from '../test/window-pair'
vi.mock('./store', (original) => crateStore(original as never))
vi.mock('./app-world', async () => {
  const { MemoryDisk } = await import('./memory-disk')
  const { testWorld } = await import('../test/test-world')
  return { appWorld: () => testWorld(new MemoryDisk()) }
})
crate.opening = () => new Promise((opened) => setTimeout(opened, 5))
vi.stubGlobal('localStorage', memoryStorage())
const settle = (ms = 50) => new Promise((done) => setTimeout(done, ms))
async function aWindow() {
  vi.resetModules()
  await import('../../sync-ports')
  const { runner } = await import('./runner.svelte')
  const { account } = await import('../../accounts/src/account.svelte')
  return { runner, account }
}
type Window = Awaited<ReturnType<typeof aWindow>>
function signIn(one: Window) {
  Object.assign(one.account, { user: { id: 'u1', syncVersion: 2 } })
  void one.runner.dropLocal()
  void one.runner.start()
}
async function signOut(one: Window) {
  Object.assign(one.account, { user: null })
  await one.runner.signedOut('u1')
  void one.runner.startLocal()
}
const wrong = () => crate.log.filter((line) => line.startsWith('WRONG'))
beforeEach(() => {
  crate.reset()
  Object.defineProperty(navigator, 'locks', { value: locksOf().manager, configurable: true })
})
describe('two windows on one crate store', () => {
  test('a follower signing in leaves the leader its account store', async () => {
    const a = await aWindow()
    await a.runner.startLocal()
    const b = await aWindow()
    void b.runner.startLocal()
    await settle()
    expect(crate.held?.account).toBe('local')
    Object.assign(a.account, { user: { id: 'u1', syncVersion: 2 } })
    await Promise.all([a.runner.start(), a.runner.dropLocal()])
    expect(a.runner.engine).not.toBeNull()
    expect(crate.held?.account).toBe('u1')
    signIn(b)
    await settle()
    expect(crate.held?.account).toBe('u1')
    expect(b.runner.engine).toBeNull()
    expect(wrong()).toEqual([])
  })
  test('signed out, one window keeps the engine, and the next takes it when it goes', async () => {
    const a = await aWindow()
    await a.runner.startLocal()
    const b = await aWindow()
    void b.runner.startLocal()
    await settle()
    expect(crate.log.filter((line) => line === 'open local')).toHaveLength(1)
    await a.runner.stop()
    await settle()
    expect(crate.held?.account).toBe('local')
    expect(crate.log.filter((line) => line === 'open local')).toHaveLength(2)
    expect(wrong()).toEqual([])
  })
  test('signing in in the window without the engine moves it to the account in the one with it', async () => {
    const a = await aWindow()
    await a.runner.startLocal()
    const b = await aWindow()
    void b.runner.startLocal()
    await settle()
    signIn(b)
    await settle()
    signIn(a)
    await settle()
    expect(crate.held?.account).toBe('u1')
    expect(a.runner.engine).not.toBeNull()
    expect(b.runner.engine).toBeNull()
    expect(wrong()).toEqual([])
  })
  test('signing out in either window leaves one engine kept signed out', async () => {
    for (const first of ['leader', 'follower'] as const) {
      crate.log.length = 0
      const a = await aWindow()
      await a.runner.startLocal()
      const b = await aWindow()
      void b.runner.startLocal()
      await settle()
      signIn(a)
      signIn(b)
      await settle()
      expect(crate.held?.account).toBe('u1')
      const [one, two] = first === 'leader' ? [a, b] : [b, a]
      const from = crate.log.length
      const leaving = signOut(one)
      await settle(5)
      await Promise.all([leaving, signOut(two)])
      await settle()
      expect(crate.held?.account).toBe('local')
      expect(crate.log.slice(from).filter((line) => line === 'open local')).toHaveLength(1)
      expect(wrong()).toEqual([])
      await a.runner.stop()
      await b.runner.stop()
      await settle()
    }
  })
})
