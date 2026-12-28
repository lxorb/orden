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
vi.stubGlobal('BroadcastChannel', undefined)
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
  return Promise.all([one.runner.dropLocal(), one.runner.start()])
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
    expect(crate.held?.account).toBe('local')
    Object.assign(b.account, { user: { id: 'u1' } })
    const device = bHub.deviceId()
    await vi.waitFor(() => expect(crate.log).toContain('look u1'))
    await Promise.race([signIn(a), signIn(b)])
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
    await signIn(a)
    expect(await device).toBe(deviceOfStore('u1'))
    expect(a.runner.engine?.core.store.opened.wasClean).toBe(true)
    expect(opens('u1')).toBe(1)
  })
})
describe('a start that a stop and a start overtake', () => {
  test.each(['asks for', 'opens', 'has opened'])(
    'leaves one engine, and a stop lets go of everything, while the start %s the store (S-1)',
    async (when) => {
      vi.stubGlobal('fetch', () => new Promise(() => undefined))
      const window = async () => {
        const one = await aWindow()
        Object.assign(one.account, { user: { id: 'u1' }, token: 't' })
        return one
      }
      const [a, b] = [await window(), await window()]
      let opened: () => void = () => undefined
      const opening = new Promise<void>((opens) => {
        crate.opening = () => {
          opens()
          return new Promise<void>((done) => (opened = done))
        }
      })
      const started = a.runner.start()
      if (when !== 'asks for') await opening
      crate.opening = () => Promise.resolve()
      if (when === 'has opened') {
        opened()
        await started
      }
      const [stopped, again] = [a.runner.stop(), a.runner.start()]
      opened()
      await Promise.all([started, stopped, again])
      expect(a.runner.engine).not.toBeNull()
      const next = b.runner.start()
      await a.runner.stop()
      await next
      expect(b.runner.engine).not.toBeNull()
      await b.runner.stop()
      expect(crate.held).toBeNull()
      expect(wrong()).toEqual([])
    },
  )
})
describe('one id for a device and an account', () => {
  test('signed in with no store yet, the hub has the id the store then takes (DEV-1)', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    const a = await aWindow()
    const hub = await import('./hub.svelte')
    Object.assign(a.account, { user: { id: 'u1' }, token: 't' })
    const before = await hub.deviceId()
    await signIn(a)
    expect(a.runner.engine?.core.store.opened.device).toBe(before)
    expect(await hub.deviceId()).toBe(before)
  })
  test('a store that has an id keeps it, and another account is another device', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    await storeHere('u1')
    const a = await aWindow()
    const hub = await import('./hub.svelte')
    Object.assign(a.account, { user: { id: 'u1' }, token: 't' })
    await signIn(a)
    expect(a.runner.engine?.core.store.opened.device).toBe(deviceOfStore('u1'))
    expect(await hub.deviceId()).toBe(deviceOfStore('u1'))
    Object.assign(a.account, { user: { id: 'u2' } })
    const other = await hub.deviceId()
    Object.assign(a.account, { user: { id: 'u3' } })
    expect(await hub.deviceId()).not.toBe(other)
  })
})
describe('an engine kept while another account signs in', () => {
  test('never speaks with the token of the account that came after', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => undefined))
    const a = await aWindow()
    Object.assign(a.account, { user: { id: 'u1' }, token: 'first' })
    await a.runner.start()
    expect(a.runner.engine).not.toBeNull()
    const signIn = signIns.at(-1)
    expect(signIn?.()?.lend((token) => token)).toBe('first')
    Object.assign(a.account, { user: { id: 'u2' }, token: 'second' })
    expect(signIn?.()).toBeNull()
  })
})
