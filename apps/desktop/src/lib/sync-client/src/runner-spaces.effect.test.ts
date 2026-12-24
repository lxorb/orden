import '../../sync-ports'
import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { Clock, ReferenceAccount, sha256 } from '@orden/sync-core/sim'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { root, watch } from '../../../../test/effects/runes.svelte'
import { keep } from '../../platform/src/api'
import { listing, testWorld, through } from '../test/test-world'
import { MemoryDisk } from './memory-disk'
import { Refused } from './transport'
import { crate, crateStore } from './memory-crate'

const at = vi.hoisted((): { world: () => unknown } => ({ world: () => null }))
vi.mock('./store', (original) => crateStore(original as never))
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  isNative: true,
}))
vi.mock('./watching', () => ({
  watchFolders: () => ({ stop: () => undefined, follow: () => undefined, caughtUp: () => undefined }),
}))
vi.mock('./app-world', () => ({ appWorld: () => at.world() }))
at.world = () => testWorld(new MemoryDisk())
providePort('sync.pairing', { pairSpaces: () => Promise.resolve(), placedApart: () => Promise.resolve(null) })
const { runner } = await import('./runner.svelte')
const { account } = await import('../../accounts/src/account.svelte')
test('a space paired, renamed or forgotten after the sidebar asked which it is reaches the sidebar (#2071)', async () => {
  const ids: (Record<string, string> | undefined)[] = []
  const stopIds = root(() => watch(() => void ids.push(runner.engine?.core.spaceIds)))
  const seen: (string | null)[] = []
  const stop = root(() => watch(() => void seen.push(runner.remoteIdFor('/Spaces/Team'))))
  flushSync()
  expect(seen).toEqual([null])
  Object.assign(account, { user: { id: 'u7' } })
  try {
    await runner.start()
    const engine = runner.engine
    expect(engine).not.toBeNull()
    engine?.core.addSpace('s-team', '/Spaces/Team', 'write')
    flushSync()
    expect(seen.at(-1)).toBe('s-team')
    expect(ids.at(-1)).toEqual({ '/Spaces/Team': 's-team' })
    engine?.core.rootMoved('s-team', '/Spaces/Crew')
    flushSync()
    expect(ids.at(-1)).toEqual({ '/Spaces/Crew': 's-team' })
    engine?.core.forgetSpace('s-team')
    flushSync()
    expect(seen.at(-1)).toBeNull()
    expect(ids.at(-1)).toEqual({})
  } finally {
    stop()
    stopIds()
    await runner.stop()
    Object.assign(account, { user: null })
  }
})
test('a space heard to be gone just after the list was read has the list read again, and again (lxorb/orden-issues#2544)', async () => {
  const listing = vi.spyOn(account, 'loadSpaces').mockResolvedValue(undefined)
  Object.assign(account, { user: { id: 'u8' }, token: 'session' })
  try {
    await runner.start()
    await runner.passNow()
    const engine = runner.engine!
    engine.core.addSpace('s-gone', '/Spaces/Gone', 'write')
    engine.core.firstDone('s-gone')
    await engine.core.commit()
    vi.spyOn(engine, 'pass').mockRejectedValue(new Refused(404, 'no such space'))
    listing.mockClear()
    runner.kick('s-gone')
    await vi.waitFor(() => expect(listing).toHaveBeenCalledTimes(2), 4000)
  } finally {
    await runner.stop()
    Object.assign(account, { user: null, token: null })
    vi.restoreAllMocks()
  }
})
describe('a folder nothing shows to be the one its space was in', () => {
  const [AT, APART] = ['/Spaces/Notes', '/Spaces/Notes 2']
  const leftBy0234 = () => {
    const notes = { 'Plan.md': { id: 'n0', version: 0, hash: sha256('plan\n') } }
    const mirror = { spaceId: 'sim', root: AT, cursor: 0, notes, offered: {}, files: {}, dropped: false, shared: false }
    keep('orden:mirrors', JSON.stringify({ account: 'u1', seen: true, mirrors: { [AT]: mirror } }))
  }
  async function signedIn() {
    const server = new ReferenceAccount(new Clock(), [{ id: 'n0', name: 'Plan.md', text: 'plan\n' }])
    const disk = new MemoryDisk()
    disk.folders.add(AT)
    at.world = () =>
      testWorld(disk, {
        account: {
          ask: async (route, ...asked) => (route === 'prepare' ? {} : through(server, 'here').ask(route, ...asked)),
        },
        list: listing(disk),
        rootIdentity: (path) => Promise.resolve(disk.folders.has(path) ? path : null),
        drives: true,
      })
    const placedApart = vi.fn(async (): Promise<string | null> => {
      for (const [path, text] of [...disk.files]) {
        if (!path.startsWith(`${AT}/`)) continue
        await disk.typed(path.replace(AT, APART), text)
        await disk.remove(path)
      }
      return AT
    })
    providePort('sync.pairing', { pairSpaces: () => Promise.resolve(), placedApart })
    Object.assign(account, { user: { id: 'u1' } })
    await runner.start()
    const engine = runner.engine
    if (!engine) throw new Error('no engine')
    engine.core.addSpace('sim', AT, 'owner')
    await engine.core.commit()
    const comes = () =>
      vi.waitFor(async () => {
        await runner.passNow()
        expect(disk.files.get(`${AT}/Plan.md`)).toBe('plan\n')
        expect([runner.status, runner.lastError]).toEqual(['idle', null])
      }, 4000)
    const parted = async () => {
      expect(Object.fromEntries(disk.files)).toEqual({ [`${AT}/Plan.md`]: 'plan\n', [`${APART}/Mine.md`]: 'mine\n' })
      expect((await server.view()).entries.map((one) => one.name)).toEqual(['Plan.md'])
    }
    return { disk, engine, placedApart, comes, parted }
  }
  afterEach(async () => {
    await runner.stop()
    crate.reset()
    localStorage.clear()
    Object.assign(account, { user: null })
  })
  test('stands apart after a sign-out, and its space goes on in a folder of its own', async () => {
    leftBy0234()
    const { disk, placedApart, comes, parted } = await signedIn()
    await disk.typed(`${AT}/Mine.md`, 'mine\n')
    await comes()
    await parted()
    expect(placedApart.mock.calls).toEqual([[AT, 'sim']])
  })
  test('is why sync says it does not sync while it cannot be set apart', async () => {
    leftBy0234()
    const { disk, placedApart, comes, parted } = await signedIn()
    placedApart.mockRejectedValueOnce(new Error('in use'))
    await disk.typed(`${AT}/Mine.md`, 'mine\n')
    await runner.passNow()
    expect([runner.status, runner.lastError]).toEqual(['error', 'in use'])
    await comes()
    await parted()
  })
  test('stands apart while signed in, too', async () => {
    const { disk, engine, placedApart, comes, parted } = await signedIn()
    await comes()
    const space = engine.core.spaces.get('sim')
    if (!space) throw new Error('no space')
    Object.assign(space, { rootId: null })
    await disk.remove(`${AT}/Plan.md`)
    await disk.typed(`${AT}/Mine.md`, 'mine\n')
    await comes()
    await parted()
    expect(placedApart).toHaveBeenCalledTimes(1)
  })
})
