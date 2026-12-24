// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { SyncSignIn } from '@orden/contracts'
import { crate, crateStore, deviceOfStore } from './memory-crate'
import { entryRow, spaceRow } from '../test/sim-device'
import { locksOf } from '../test/window-pair'
vi.mock('./store', (original) => crateStore(original as never))
const signIns: (() => SyncSignIn | null)[] = []
vi.mock('./app-world', async () => {
  const { MemoryDisk } = await import('./memory-disk')
  const { testWorld } = await import('../test/test-world')
  return {
    appWorld: (signIn: () => SyncSignIn | null) => {
      signIns.push(signIn)
      return testWorld(new MemoryDisk(), { account: { ask: () => Promise.resolve(null) } })
    },
  }
})
crate.opening = () => new Promise((opened) => setTimeout(opened, 5))
vi.stubGlobal('BroadcastChannel', undefined)
const settle = (ms = 50) => new Promise((done) => setTimeout(done, ms))
async function aWindow() {
  vi.resetModules()
  await import('../../sync-ports')
  const { workspace } = await import('../../workspace/src/api')
  workspace.changeSpaces(() => [{ id: 'notes', root: '/Notes', name: 'Notes' }])
  const { runner } = await import('./runner.svelte')
  const { account } = await import('../../accounts/src/account.svelte')
  return { runner, account }
}
type Window = Awaited<ReturnType<typeof aWindow>>
function signIn(one: Window) {
  Object.assign(one.account, { user: { id: 'u1' } })
  void one.runner.dropLocal()
  void one.runner.start()
}
const wrong = () => crate.log.filter((line) => line.startsWith('WRONG'))
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
}))
vi.mock('./watching', () => ({
  watchFolders: () => ({
    stop: () => undefined,
    follow: () => undefined,
    caughtUp: () => undefined,
  }),
}))
async function storeHere(id: string) {
  const { MemoryStore } = await import('./memory-store')
  const mem = new MemoryStore(deviceOfStore(id))
  crate.mems.set(id, mem)
  const session = mem.open()
  await session.cleanExit(true)
  await session.close()
  return mem
}
const opens = (id: string) => crate.log.filter((line) => line === `open ${id}`).length
beforeEach(() => {
  crate.reset()
  const query = () => Promise.resolve({ held: [], pending: [] })
  signIns.length = 0
  Object.defineProperty(navigator, 'locks', { value: Object.assign(locksOf().manager, { query }), configurable: true })
})
describe('the hub asking the device id', () => {
  test('as the account signs in, before the engine kept signed out let go, the ids carry (M3-1)', async () => {
    const { MemoryStore } = await import('./memory-store')
    const { put, get } = await import('./store')
    const local = new MemoryStore('local')
    crate.mems.set('local', local)
    const id = '3c'.repeat(16)
    const seed = local.open()
    await seed.write([
      put('spaces', spaceRow('local-1', '/Notes', 1)),
      put('entries', entryRow({ id, space_id: 'local-1', name: 'Plan.md' })),
    ])
    await seed.close()
    await storeHere('u1')
    const a = await aWindow()
    await a.runner.startLocal()
    const b = await aWindow()
    const bHub = await import('./hub.svelte')
    void b.runner.startLocal()
    await settle()
    expect(crate.held?.account).toBe('local')
    Object.assign(b.account, { user: { id: 'u1' } })
    const device = bHub.deviceId()
    await settle(20)
    signIn(a)
    signIn(b)
    await settle(200)
    const engine = a.runner.engine ?? b.runner.engine
    expect(engine).not.toBeNull()
    expect(await device).toBe(engine?.core.store.opened.device)
    expect(opens('u1')).toBe(1)
    const [row] = await engine!.core.store.read([get('meta', 'carried:/Notes')])
    expect(JSON.parse(String(row?.value))).toEqual({ 'Plan.md': id })
    expect(wrong()).toEqual([])
  })
  test('with no engine anywhere, it is the one the store of the account keeps', async () => {
    await storeHere('u1')
    const one = await aWindow()
    const hub = await import('./hub.svelte')
    Object.assign(one.account, { user: { id: 'u1' } })
    expect(await hub.deviceId()).toBe(deviceOfStore('u1'))
    expect(crate.held).toBeNull()
    expect(opens('u1')).toBe(0)
  })
})
describe('the device id read beside the store', () => {
  test('asked at launch, before the engine opens the store, leaves a clean quit clean (S-2)', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    await storeHere('u1')
    const a = await aWindow()
    const hub = await import('./hub.svelte')
    Object.assign(a.account, { user: { id: 'u1' }, token: 't' })
    const device = hub.deviceId()
    await settle(100)
    signIn(a)
    await settle(300)
    expect(await device).toBe(deviceOfStore('u1'))
    expect(a.runner.engine?.core.store.opened.wasClean).toBe(true)
    expect(opens('u1')).toBe(1)
  })
})
describe('a start that a stop and a start overtake', () => {
  for (const gap of [0, 1, 3, 6, 12, 30]) {
    test(`leaves one engine, and a stop lets go of everything (S-1, ${gap} ms)`, async () => {
      vi.stubGlobal('fetch', () => new Promise(() => undefined))
      const a = await aWindow()
      Object.assign(a.account, { user: { id: 'u1' }, token: 't' })
      void a.runner.start()
      if (gap) await settle(gap)
      void a.runner.stop()
      void a.runner.start()
      await settle(300)
      const b = await aWindow()
      Object.assign(b.account, { user: { id: 'u1' }, token: 't' })
      void b.runner.start()
      await settle(300)
      expect(a.runner.engine ?? b.runner.engine).not.toBeNull()
      await a.runner.stop()
      await b.runner.stop()
      const c = await aWindow()
      Object.assign(c.account, { user: { id: 'u1' }, token: 't' })
      void c.runner.start()
      await vi.waitFor(() => expect(c.runner.engine).not.toBeNull())
      await c.runner.stop()
      expect(wrong()).toEqual([])
    })
  }
})
describe('one id for a device and an account', () => {
  test('signed in with no store yet, the hub has the id the store then takes (DEV-1)', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    const a = await aWindow()
    const hub = await import('./hub.svelte')
    Object.assign(a.account, { user: { id: 'u1' }, token: 't' })
    const before = await hub.deviceId()
    signIn(a)
    await settle(300)
    expect(a.runner.engine?.core.store.opened.device).toBe(before)
    expect(await hub.deviceId()).toBe(before)
  })
  test('a store that has an id keeps it, and another account is another device', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    await storeHere('u1')
    const a = await aWindow()
    const hub = await import('./hub.svelte')
    Object.assign(a.account, { user: { id: 'u1' }, token: 't' })
    signIn(a)
    await settle(300)
    expect(a.runner.engine?.core.store.opened.device).toBe(deviceOfStore('u1'))
    expect(await hub.deviceId()).toBe(deviceOfStore('u1'))
    Object.assign(a.account, { user: { id: 'u2' } })
    const other = await hub.deviceId()
    Object.assign(a.account, { user: { id: 'u3' } })
    expect(await hub.deviceId()).not.toBe(other)
  })
})
describe('a stop and a start in one tick', () => {
  test('the start comes after the stop, and the window keeps an engine (DEV-2)', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    const a = await aWindow()
    Object.assign(a.account, { user: { id: 'u1' }, token: 't' })
    await a.runner.start()
    await settle(100)
    expect(a.runner.engine).not.toBeNull()
    void a.runner.stop()
    void a.runner.start()
    await settle(500)
    expect(a.runner.engine).not.toBeNull()
    expect(wrong()).toEqual([])
  })
})
describe('an engine kept while another account signs in', () => {
  test('never speaks with the token of the account that came after', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    const a = await aWindow()
    Object.assign(a.account, { user: { id: 'u1' }, token: 'first' })
    await a.runner.start()
    await settle(100)
    expect(a.runner.engine).not.toBeNull()
    const signIn = signIns.at(-1)
    expect(signIn?.()?.lend((token) => token)).toBe('first')
    Object.assign(a.account, { user: { id: 'u2' }, token: 'second' })
    expect(signIn?.()).toBeNull()
  })
})
