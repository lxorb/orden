import 'fake-indexeddb/auto'
import '../../sync-ports'
import { afterAll, expect, test, vi } from 'vitest'
import type { SpaceChange, SpaceNews } from '../../crate/src/api'
import { memoryStorage } from '../../../../test/disk'
import { testWorld } from '../test/test-world'

vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
}))
const disk = vi.hoisted(() => ({
  heard: (_news: SpaceNews): void => undefined,
  listed: (): Promise<unknown[]> => Promise.resolve([]),
}))
vi.mock('../../crate/src/api', async (original) => ({
  ...(await original<typeof import('../../crate/src/api')>()),
  scanSpace: () => disk.listed(),
  watchSpaces: (_roots: string[], heard: (news: SpaceNews) => void) => {
    disk.heard = heard
    return Promise.resolve()
  },
}))
const opening = vi.hoisted(() => ({ store: (): unknown => null, world: (): unknown => null }))
vi.mock('./store', async (original) => ({
  ...(await original<typeof import('./store')>()),
  openSyncStore: () => Promise.resolve(opening.store()),
}))
vi.mock('./app-world', () => ({ appWorld: () => opening.world() }))
vi.stubGlobal('localStorage', memoryStorage())
const page = { addEventListener: () => undefined, removeEventListener: () => undefined }
vi.stubGlobal('window', page)
vi.stubGlobal('document', { ...page, hidden: false, visibilityState: 'visible' })
const { MemoryDisk, MemoryStore, runner } = await import('./api')
const { account } = await import('../../accounts/src/api')
const second = new (runner.constructor as new () => typeof runner)()
afterAll(async () => {
  await second.stop()
  await runner.stop()
  vi.unstubAllGlobals()
})
const told = (kind: 'created' | 'removed', path: string): SpaceChange => ({
  kind,
  path,
  dir: false,
  size: 1,
  mtime: 1,
  id: null,
})
const files = new MemoryDisk()
const hears = async (...changes: SpaceChange[]) => {
  disk.heard({ root: '/s', changes, scan: false, gone: false })
  await new Promise((done) => setTimeout(done, 30))
}
const note = { kind: 'file', root: '/s' } as const
test('what another window does to a note keeps its id, however early the disk is heard of (lxorb/orden-issues#2670)', async () => {
  const store = new MemoryStore('device-a')
  opening.store = () => store.open()
  opening.world = () => testWorld(files, { rootIdentity: () => Promise.resolve('disk') })
  account.user = { id: 'a', email: 'a@example.com' } as never
  await runner.start()
  const { engine } = runner
  if (!engine) throw new Error('the window did not take the engine')
  engine.core.addSpace('s1', '/s', 'owner')
  Object.assign(engine.core.spaces.get('s1') ?? {}, { rootId: 'disk' })
  engine.core.firstDone('s1')
  await engine.core.commit()
  await files.typed('/s/Plan.md', 'words')
  const id = await engine.created('/s/Plan.md', false, 'words')
  void second.start()
  await second.doer({ op: 'moved', from: '/s/Plan.md', to: '/s/Goals.md', ...note }, async () => {
    await files.move('/s/Plan.md', '/s/Goals.md')
    await hears(told('removed', '/s/Plan.md'), told('created', '/s/Goals.md'))
  })
  await vi.waitFor(() => expect(engine.entryAt('/s/Goals.md')?.id).toBe(id))
  await second.doer({ op: 'removed', path: '/s/Goals.md', ...note }, async () => {
    await files.remove('/s/Goals.md')
    await hears(told('removed', '/s/Goals.md'))
    return 'trash-1'
  })
  await vi.waitFor(() => expect(engine.entryAt('/s/Goals.md')).toBeNull())
  await files.typed('/s/Goals.md', 'another note')
  await hears(told('created', '/s/Goals.md'))
  await second.doer({ op: 'created', path: '/s/Goals.md', ...note }, async () => {
    await files.typed('/s/Goals 2.md', 'words')
    await hears(told('created', '/s/Goals 2.md'))
    await second.follow({ op: 'created', path: '/s/Goals 2.md', back: 'trash-1', ...note })
  })
  await vi.waitFor(() => expect(engine.entryAt('/s/Goals 2.md')?.id).toBe(id))
})
test('a note to be one with other devices’ is that still when another window made it and the disk is heard of first', async () => {
  const day = '/s/2026-12-23.md'
  await files.typed(day, 'words')
  await hears(told('created', day))
  const id = runner.engine?.entryAt(day)?.id
  expect(id).toBeDefined()
  runner.mergeable(day)
  await second.follow({ op: 'created', path: day, ...note })
  await hears(told('created', day))
  await vi.waitFor(() => {
    const makes = runner.engine?.core.spaces
      .get('s1')
      ?.outbox.flatMap(({ record }) => (record.t === 'op' && record.op.t === 'create' ? [record.op] : []))
    expect(makes?.find((one) => one.id === id)?.mergeable).toEqual({ text: '' })
  })
})
test('a folder another window renames while the space is looked at does not come back under its old name', async () => {
  await files.mkdir('/s/Old')
  const id = await runner.engine?.created('/s/Old', true)
  let looked = (): void => undefined
  const looking = new Promise<void>((started) => {
    disk.listed = async () => {
      started()
      await new Promise<void>((done) => (looked = done))
      return [{ path: '/s/Old', dir: true, size: 0, mtime: 1, id: null }]
    }
  })
  disk.heard({ root: '/s', changes: [], scan: true, gone: false })
  await looking
  await second.doer({ op: 'moved', from: '/s/Old', to: '/s/New', kind: 'folder', root: '/s' }, async () => {
    await files.move('/s/Old', '/s/New')
    looked()
  })
  await hears()
  await vi.waitFor(() => expect(runner.engine?.entryAt('/s/New')?.id).toBe(id))
  await hears()
  expect(runner.engine?.entryAt('/s/Old')).toBeNull()
})
