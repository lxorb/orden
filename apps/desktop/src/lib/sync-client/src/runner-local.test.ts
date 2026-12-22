import '../../sync-ports'
// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { hash32 } from '@orden/sync-core'
import { memoryStorage } from '../test/memory-storage'
const said = vi.hoisted(() => [] as string[])
const stores = vi.hoisted(() => new Map<string, unknown>())
const folder = vi.hoisted((): { listed: [] | null } => ({ listed: [] }))
vi.mock('./store', async (importOriginal) => {
  const original = await importOriginal<typeof import('./store')>()
  return {
    ...original,
    openSyncStore: async (id: string) => {
      said.push(`open ${id}`)
      const { MemoryStore } = await import('./memory-store')
      await new Promise((settle) => setTimeout(settle, 5))
      const kept = (stores.get(id) as InstanceType<typeof MemoryStore> | undefined) ?? new MemoryStore(id)
      stores.set(id, kept)
      const store = kept.open()
      return {
        ...store,
        close: () => {
          said.push(`close ${id}`)
          return store.close()
        },
      }
    },
    forgetSyncStore: (id: string) => {
      said.push(`forget ${id}`)
      stores.delete(id)
      return Promise.resolve()
    },
  }
})
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
}))
vi.mock('./watching', () => ({
  watchFolders: () => ({ stop: () => undefined, follow: () => undefined, caughtUp: () => undefined }),
}))
const waits = vi.hoisted((): number[] => [])
vi.mock('./cadence', async (importOriginal) => {
  const original = await importOriginal<typeof import('./cadence')>()
  const nextPassIn: typeof original.nextPassIn = (at, spread) => {
    const wait = original.nextPassIn(at, spread)
    waits.push(wait)
    return wait
  }
  return { ...original, nextPassIn }
})
const { MemoryDisk } = await import('./memory-disk')
vi.mock('./app-world', () => {
  return {
    appWorld: () => ({
      disk: new MemoryDisk(),
      account: { ask: () => Promise.resolve(null) },
      name: 'here',
      now: () => 1000,
      random: Math.random,
      digest: (text: string) => Promise.resolve(String(hash32('a', text))),
      join: (root: string, path: string) => `${root}/${path}`,
      foldsCase: true,
      platform: 'other',
      list: () => Promise.resolve(folder.listed),
    }),
  }
})
vi.stubGlobal('localStorage', memoryStorage())
const { get, MemoryStore, put, runner, scan } = await import('./api')
const { account } = await import('../../accounts/src/account.svelte')
describe('the engine kept signed out', () => {
  beforeEach(async () => {
    await runner.stop()
    Object.assign(account, { user: null })
    said.length = 0
    stores.clear()
  })
  test('is nobody’s to ask about, and lets go of its store before the account’s opens', async () => {
    await runner.startLocal()
    expect(said).toEqual(['open local'])
    expect(runner.engine).toBeNull()
    Object.assign(account, { user: { id: 'u1', syncVersion: 2 } })
    const starting = runner.start()
    const dropping = runner.dropLocal()
    await Promise.all([starting, dropping])
    expect(said.slice(0, 2)).toEqual(['open local', 'close local'])
    expect(said).toContain('open u1')
    expect(said.lastIndexOf('forget local')).toBeLessThan(said.indexOf('open u1'))
    expect(said).toContain('forget local')
    expect(said).not.toContain('close u1')
    expect(runner.engine).not.toBeNull()
    await runner.stop()
    Object.assign(account, { user: null })
  })
  test('does not start while somebody is signed in', async () => {
    said.length = 0
    Object.assign(account, { user: { id: 'u1', syncVersion: 2 } })
    await runner.startLocal()
    expect(said).toEqual([])
    Object.assign(account, { user: null })
  })
  test('waits five minutes for its next pass only once a space’s folder could be listed', async () => {
    const { workspace } = await import('../../workspace/src/api')
    workspace.changeSpaces(() => [{ id: 'w1', name: 'Notes', root: '/Spaces/Notes' }])
    folder.listed = null
    waits.length = 0
    try {
      await runner.startLocal()
      await runner.passNow()
      expect(waits.length).toBeGreaterThan(0)
      expect(Math.max(...waits)).toBeLessThanOrEqual(30_000)
      folder.listed = []
      await runner.passNow()
      expect(waits.at(-1)).toBe(5 * 60_000)
    } finally {
      folder.listed = []
      await runner.stop()
      workspace.changeSpaces(() => [])
    }
  })
  test('follows a space whose folder moved before the page ran, keeping its ids (#552)', async () => {
    said.length = 0
    const local = new MemoryStore('local')
    stores.set('local', local)
    const id = '7d'.repeat(16)
    await local.open().write([
      put('spaces', {
        space_id: 'local-9',
        root: '/Vault/Notes',
        cursor: 1,
        role: 'owner',
        store: null,
      }),
      put('entries', {
        id,
        space_id: 'local-9',
        kind: 'note',
        parent: null,
        name: 'Plan.md',
        local_path: 'Plan.md',
        file_key: null,
        written_hash: null,
        mtime: null,
        size: null,
        seq: 1,
        deleted: false,
      }),
    ])
    const { noteRootsMoved, rootsMoved } = await import('../../workspace/src/roots-moved')
    noteRootsMoved([{ from: '/Vault/Notes', to: '/Spaces/Notes' }])
    const { workspace } = await import('../../workspace/src/api')
    workspace.changeSpaces(() => [{ id: 'w9', name: 'Notes', root: '/Spaces/Notes' }])
    try {
      await runner.startLocal()
      await new Promise((settle) => setTimeout(settle, 50))
      const [row] = await local.open().read([get('spaces', 'local-9')])
      expect(row).toMatchObject({ space_id: 'local-9', root: '/Spaces/Notes' })
      expect(rootsMoved()).toEqual([])
    } finally {
      await runner.stop()
      workspace.changeSpaces(() => [])
      stores.delete('local')
    }
  })
  test('keeps a space whose folder is away, its ids, what it knows of its notes and its mount, has it back as itself, and forgets it only when the person removes it (lxorb/orden-issues#2203)', async () => {
    said.length = 0
    const mountKey = (space: string) => `root:${space}`
    const local = new MemoryStore('local')
    stores.set('local', local)
    const id = '4e'.repeat(16)
    await local.open().write([
      put('spaces', { space_id: 'local-4', root: '/Drive/Notes', cursor: 1, role: 'owner', store: null }),
      put('entries', {
        id,
        space_id: 'local-4',
        kind: 'note',
        parent: null,
        name: 'Plan.md',
        local_path: 'Plan.md',
        file_key: null,
        written_hash: null,
        mtime: null,
        size: null,
        seq: 1,
        deleted: false,
      }),
      put('meta', { key: mountKey('local-4'), value: 'drive' }),
      put('meta', { key: 'first:local-4', value: 1 }),
    ])
    const { workspace } = await import('../../workspace/src/api')
    workspace.changeSpaces(() => [])
    const kept = async () => {
      const store = local.open()
      const [space] = await store.read([get('spaces', 'local-4')])
      const [entry] = await store.read([get('entries', id)])
      const [mount] = await store.read([get('meta', mountKey('local-4'))])
      return { space: space?.root, entry: entry?.id, mount: mount?.value }
    }
    try {
      await runner.startLocal()
      await runner.passNow()
      expect(await kept()).toEqual({ space: '/Drive/Notes', entry: id, mount: 'drive' })
      workspace.changeSpaces(() => [{ id: 'w4', name: 'Notes', root: '/Drive/Notes' }])
      await runner.passNow()
      expect(await kept()).toEqual({ space: '/Drive/Notes', entry: id, mount: 'drive' })
      await runner.forget('/Drive/Notes')
      expect(await kept()).toEqual({ space: undefined, entry: undefined, mount: undefined })
    } finally {
      await runner.stop()
      workspace.changeSpaces(() => [])
      stores.delete('local')
    }
  })
  test('renamed onto a folder sync already knows as a space, keeps both and forgets neither (lxorb/orden-issues#2203)', async () => {
    said.length = 0
    const local = new MemoryStore('local')
    stores.set('local', local)
    await local
      .open()
      .write([
        put('spaces', { space_id: 'local-6', root: '/Spaces/Notes', cursor: 1, role: 'owner', store: null }),
        put('spaces', { space_id: 'local-7', root: '/Spaces/Ideas', cursor: 1, role: 'owner', store: null }),
      ])
    const { workspace } = await import('../../workspace/src/api')
    workspace.changeSpaces(() => [{ id: 'w7', name: 'Ideas', root: '/Spaces/Ideas' }])
    try {
      await runner.startLocal()
      await runner.passNow()
      await runner.follow({ op: 'moved', kind: 'space', from: '/Spaces/Notes', to: '/Spaces/Ideas', root: null })
      const [spaces] = await local.open().read([scan('spaces')])
      expect(spaces.map((one) => [one.space_id, one.root]).sort()).toEqual([
        ['local-6', '/Spaces/Notes'],
        ['local-7', '/Spaces/Ideas'],
      ])
    } finally {
      await runner.stop()
      workspace.changeSpaces(() => [])
      stores.delete('local')
    }
  })
  test('carries the ids of what it kept into the account’s store, for each space’s first pass', async () => {
    said.length = 0
    const local = new MemoryStore('local')
    stores.set('local', local)
    const id = '3c'.repeat(16)
    await local.open().write([
      put('spaces', { space_id: 'local-1', root: '/Notes', cursor: 1, role: 'owner', store: null }),
      put('entries', {
        id,
        space_id: 'local-1',
        kind: 'note',
        parent: null,
        name: 'Plan.md',
        local_path: 'Plan.md',
        file_key: null,
        written_hash: null,
        mtime: null,
        size: null,
        seq: 1,
        deleted: false,
      }),
    ])
    Object.assign(account, { user: { id: 'u2', syncVersion: 2 } })
    await Promise.all([runner.dropLocal(), runner.start()])
    expect(said).toContain('forget local')
    expect(stores.has('local')).toBe(false)
    const [row] = await runner.engine!.core.store.read([get('meta', 'carried:/Notes')])
    expect(JSON.parse(String(row?.value))).toEqual({ 'Plan.md': id })
    await runner.stop()
    Object.assign(account, { user: null })
  })
  test('is handed the ids of what the account kept, signing out, and which account they came from', async () => {
    said.length = 0
    const kept = new MemoryStore('u3')
    stores.set('u3', kept)
    const id = '5f0c1d7e-2b8a-4c1e-9d3f-0a1b2c3d4e5f'
    await kept.open().write([
      put('spaces', { space_id: 's3', root: '/Notes', cursor: 1, role: 'owner', store: null }),
      put('entries', {
        id,
        space_id: 's3',
        kind: 'note',
        parent: null,
        name: 'Plan.md',
        local_path: 'Plan.md',
        file_key: null,
        written_hash: null,
        mtime: null,
        size: null,
        seq: 1,
        deleted: false,
      }),
    ])
    Object.assign(account, { user: { id: 'u3', syncVersion: 2 } })
    await runner.start()
    await runner.signedOut('u3')
    Object.assign(account, { user: null })
    await runner.startLocal()
    const local = stores.get('local') as InstanceType<typeof MemoryStore>
    const [ids, from] = await local.open().read([get('meta', 'carried:/Notes'), get('meta', 'from:/Notes')])
    expect(JSON.parse(String(ids?.value))).toEqual({ 'Plan.md': id })
    expect(JSON.parse(String(from?.value))).toEqual({ account: 'u3', ids: [id] })
    await runner.stop()
  })
  test('passes at once after a change to the tree, and only after the nudge after words (#2280)', async () => {
    await runner.startLocal()
    await vi.waitFor(() => expect(runner.passing).toBe(false))
    await runner.wrote('/Notes/Plan.md', 'words')
    expect(runner.passing).toBe(false)
    await runner.follow({ op: 'removed', kind: 'file', path: '/Notes/Gone.md', root: '/Notes' })
    expect(runner.passing).toBe(true)
    await runner.stop()
  })
})
