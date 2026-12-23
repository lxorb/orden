import '../../sync-ports'
import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { root, watch } from '../../../../test/effects/runes.svelte'
import { Refused } from './transport'
import { crateStore } from './memory-crate'

vi.mock('./store', (original) => crateStore(original as never))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
}))
vi.mock('./watching', () => ({
  watchFolders: () => ({ stop: () => undefined, follow: () => undefined }),
}))
vi.mock('../../space-pairing/src/api', () => ({ pairSpaces: () => Promise.resolve() }))
vi.mock('./app-world', async () => {
  const { MemoryDisk } = await import('./memory-disk')
  const { testWorld } = await import('../test/test-world')
  return { appWorld: () => testWorld(new MemoryDisk()) }
})
const { runner } = await import('./runner.svelte')
const { account } = await import('../../accounts/src/account.svelte')
test('a space paired, renamed or forgotten after the sidebar asked which it is reaches the sidebar (#2071)', async () => {
  const ids: (Record<string, string> | undefined)[] = []
  const stopIds = root(() => watch(() => void ids.push(runner.engine?.core.spaceIds)))
  const seen: (string | null)[] = []
  const stop = root(() => watch(() => void seen.push(runner.remoteIdFor('/Spaces/Team'))))
  flushSync()
  expect(seen).toEqual([null])
  Object.assign(account, { user: { id: 'u7', syncVersion: 2 } })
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
  Object.assign(account, { user: { id: 'u8', syncVersion: 2 }, token: 'session' })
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
