import '../../sync-ports'
// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { crate, crateStore } from './memory-crate'
const folder = vi.hoisted(
  (): {
    listed: [] | null
    typed: (path: string, words: string) => void
    holds: Record<string, string>
    files: Map<string, string>
  } => ({ listed: [], typed: () => undefined, holds: {}, files: new Map() }),
)
vi.mock('./store', (original) => crateStore(original as never))
vi.mock('../../platform/src/tauri', () => ({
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
  return { nextPassIn }
})
vi.mock('./app-world', async () => {
  const { MemoryDisk } = await import('./memory-disk')
  const { testWorld } = await import('../test/test-world')
  return {
    appWorld: () => {
      const disk = new MemoryDisk()
      disk.folders.add('/Spaces/Notes')
      for (const [path, words] of Object.entries(folder.holds)) disk.files.set(path, words)
      folder.files = disk.files
      folder.typed = (path, words) => void disk.typed(path, words)
      return testWorld(disk, { list: () => Promise.resolve(folder.listed), now: () => Date.now() })
    },
  }
})
const { get, MemoryStore, put, runner, scan } = await import('./api')
const { entryRow, rootKey, rootOf, rootRow, spaceRow } = await import('../test/sim-device')
const { account } = await import('../../accounts/src/account.svelte')
const { Engine } = await import('./engine')
describe('the engine kept signed out', () => {
  beforeEach(async () => {
    await runner.stop()
    Object.assign(account, { user: null })
    crate.log.length = 0
    crate.mems.clear()
  })
  test('is nobody’s to ask about, and lets go of its store before the account’s opens', async () => {
    await runner.startLocal()
    expect(crate.log).toEqual(['open local'])
    expect(runner.engine).toBeNull()
    Object.assign(account, { user: { id: 'u1' } })
    const starting = runner.start()
    const dropping = runner.dropLocal()
    await Promise.all([starting, dropping])
    expect(crate.log.slice(0, 2)).toEqual(['open local', 'close local'])
    expect(crate.log).toContain('open u1')
    expect(crate.log.lastIndexOf('forget local')).toBeLessThan(crate.log.indexOf('open u1'))
    expect(crate.log).toContain('forget local')
    expect(crate.log).not.toContain('close u1')
    expect(runner.engine).not.toBeNull()
    await runner.stop()
    Object.assign(account, { user: null })
  })
  test('an account signed in while the one before is still leaving starts once that one is gone', async () => {
    Object.assign(account, { user: { id: 'u1' } })
    await runner.start()
    const leaving = runner.signedOut('u1')
    Object.assign(account, { user: { id: 'u2' } })
    await Promise.all([leaving, runner.start()])
    expect(crate.log.indexOf('forget u1')).toBeLessThan(crate.log.indexOf('open u2'))
    expect(runner.engine).not.toBeNull()
    await runner.stop()
    Object.assign(account, { user: null })
  })
  test('a guest who came and went while an account was leaving is not started, the one after is', async () => {
    const [guest, who] = [vi.spyOn(account, 'guest', 'get'), vi.spyOn(account, 'who', 'get')]
    who.mockReturnValue('u1')
    Object.assign(account, { user: { id: 'u1' } })
    await runner.start()
    const leaving = runner.signedOut('u1')
    Object.assign(account, { user: null })
    const came = ['g1', 'g2'].map((id) => {
      guest.mockReturnValue({ id, name: 'Guest' })
      who.mockReturnValue(`guest:${id}`)
      return Promise.all([runner.start(), id === 'g1' && runner.stop()])
    })
    await Promise.all([leaving, ...came])
    expect(crate.log.filter((one) => one.startsWith('open')).slice(-1)).toEqual(['open guest:g2'])
    expect(crate.log).not.toContain('open guest:g1')
    vi.restoreAllMocks()
    await runner.stop()
  })
  test('does not start while somebody is signed in', async () => {
    crate.log.length = 0
    Object.assign(account, { user: { id: 'u1' } })
    await runner.startLocal()
    expect(crate.log).toEqual([])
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
      expect(waits.at(-1)).toBeGreaterThan(4 * 60_000)
    } finally {
      folder.listed = []
      await runner.stop()
      workspace.changeSpaces(() => [])
    }
  })
  test('shows a file left at a hidden name once its space had its first pass: long ago, just now, or at the second try (lxorb/orden-issues#2923)', async () => {
    const { workspace } = await import('../../workspace/src/api')
    const root = '/Spaces/Notes'
    const [hidden, shown] = [`${root}/.orden-moving-1abc-Trip.md`, `${root}/Trip.md`]
    workspace.changeSpaces(() => [{ id: 'w1', name: 'Notes', root }])
    try {
      for (const first of ['long ago', 'just now', 'at the second try']) {
        const local = new MemoryStore('local')
        crate.mems.set('local', local)
        if (first === 'long ago') {
          await local
            .open()
            .write([put('spaces', spaceRow('local-5', root, 1)), put('meta', { key: 'first:local-5', value: 1 })])
        }
        folder.holds = { [hidden]: 'trip' }
        folder.listed = first === 'at the second try' ? null : []
        await runner.startLocal()
        await runner.passNow()
        if (first === 'at the second try') {
          expect([...folder.files.keys()]).toEqual([hidden])
          folder.listed = []
          await runner.passNow()
        }
        expect([first, ...folder.files]).toEqual([first, [shown, 'trip']])
        folder.files.set(hidden, 'later')
        await runner.passNow()
        expect(folder.files.has(hidden)).toBe(true)
        await runner.stop()
      }
    } finally {
      folder.holds = {}
      folder.listed = []
      await runner.stop()
      workspace.changeSpaces(() => [])
      crate.mems.delete('local')
    }
  })
  test('with something no pass can send, an hour without a change brings few passes, and a change one at once (lxorb/orden-issues#2833)', async () => {
    const { workspace } = await import('../../workspace/src/api')
    workspace.changeSpaces(() => [{ id: 'w1', name: 'Notes', root: '/Spaces/Notes' }])
    const stuck = vi.spyOn(Engine.prototype, 'waiting').mockReturnValue(true)
    vi.useFakeTimers()
    try {
      void runner.startLocal()
      await vi.advanceTimersByTimeAsync(1_000)
      waits.length = 0
      await vi.advanceTimersByTimeAsync(3_600_000)
      expect(waits.length).toBeGreaterThan(5)
      expect(waits.length).toBeLessThan(20)
      waits.length = 0
      runner.nudge({ paths: ['/Spaces/Notes/Plan.md'] })
      await vi.advanceTimersByTimeAsync(2_000)
      expect(waits).toEqual([2_000])
    } finally {
      vi.useRealTimers()
      stuck.mockRestore()
      await runner.stop()
      workspace.changeSpaces(() => [])
    }
  })
  test('out of sight with nothing to send, a pass that keeps failing comes less and less often (lxorb/orden-issues#3257)', async () => {
    const { workspace } = await import('../../workspace/src/api')
    workspace.changeSpaces(() => [{ id: 'w1', name: 'Notes', root: '/Spaces/Notes' }])
    folder.listed = null
    vi.stubGlobal('document', { hidden: true, visibilityState: 'hidden' })
    vi.useFakeTimers()
    try {
      void runner.startLocal()
      await elapse(1_000)
      waits.length = 0
      await elapse(3_600_000)
      expect(waits.length).toBeGreaterThan(3)
      expect(waits.length).toBeLessThan(20)
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      folder.listed = []
      await runner.stop()
      workspace.changeSpaces(() => [])
    }
  })
  test('joins no open note, so a save it reads late takes nothing typed since out of one (lxorb/orden-issues#2893)', async () => {
    const { workspace } = await import('../../workspace/src/api')
    const { NoteDoc } = await import('../../documents/src/api')
    const [root, path] = ['/Spaces/Notes', '/Spaces/Notes/New.md']
    workspace.changeSpaces(() => [{ id: 'w1', name: 'Notes', root }])
    const note = new NoteDoc({ kind: 'note', path, name: 'New.md', text: 'Line', dirty: true }, () => undefined)
    const open = vi.spyOn(workspace, 'openNotes', 'get').mockReturnValue([{ key: note.key, path, note }])
    const type = (insert: string) => {
      const end = note.text.length
      note.live!.edit([{ from: end, to: end, insert }], { userEvent: 'input.type' })
    }
    try {
      await runner.startLocal()
      await runner.passNow()
      folder.typed(path, 'Line')
      await runner.follow({ op: 'created', kind: 'file', path, root, key: note.key })
      for (const [saved = '', since = ''] of ['ab', 'cd', 'ef']) {
        type(saved)
        folder.typed(path, note.text)
        type(since)
        await runner.wrote(path)
      }
      expect(note.text).toBe('Lineabcdef')
      expect(runner.joinedOf(note)).toBeNull()
    } finally {
      open.mockRestore()
      await runner.stop()
      workspace.changeSpaces(() => [])
    }
  })
  test('follows a space whose folder moved before the page ran, keeping its ids (#552)', async () => {
    crate.log.length = 0
    const local = new MemoryStore('local')
    crate.mems.set('local', local)
    const id = '7d'.repeat(16)
    await local
      .open()
      .write([
        put('spaces', spaceRow('local-9', '/Vault/Notes', 1)),
        put('entries', entryRow({ id, space_id: 'local-9', name: 'Plan.md' })),
      ])
    const { noteRootsMoved, rootsMoved } = await import('../../workspace/src/roots-moved')
    noteRootsMoved([{ from: '/Vault/Notes', to: '/Spaces/Notes' }])
    const { workspace } = await import('../../workspace/src/api')
    workspace.changeSpaces(() => [{ id: 'w9', name: 'Notes', root: '/Spaces/Notes' }])
    try {
      await runner.startLocal()
      const [row] = await local.open().read([get('spaces', 'local-9')])
      expect(row).toMatchObject({ space_id: 'local-9', root: '/Spaces/Notes' })
      expect(rootsMoved()).toEqual([])
    } finally {
      await runner.stop()
      workspace.changeSpaces(() => [])
      crate.mems.delete('local')
    }
  })
  test('keeps a space whose folder is away, its ids, what it knows of its notes and its mount, has it back as itself, and forgets it only when the person removes it (lxorb/orden-issues#2203)', async () => {
    crate.log.length = 0
    const local = new MemoryStore('local')
    crate.mems.set('local', local)
    const id = '4e'.repeat(16)
    await local
      .open()
      .write([
        put('spaces', spaceRow('local-4', '/Drive/Notes', 1)),
        put('entries', entryRow({ id, space_id: 'local-4', name: 'Plan.md' })),
        put('meta', rootRow('local-4', { rootId: 'drive' })),
        put('meta', { key: 'first:local-4', value: 1 }),
      ])
    const { workspace } = await import('../../workspace/src/api')
    workspace.changeSpaces(() => [])
    const kept = async () => {
      const store = local.open()
      const [space] = await store.read([get('spaces', 'local-4')])
      const [entry] = await store.read([get('entries', id)])
      const [mount] = await store.read([get('meta', rootKey('local-4'))])
      return { space: space?.root, entry: entry?.id, mount: mount ? rootOf(mount)?.[1].rootId : undefined }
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
      crate.mems.delete('local')
    }
  })
  test('renamed onto a folder sync already knows as a space, keeps both and forgets neither (lxorb/orden-issues#2203)', async () => {
    crate.log.length = 0
    const local = new MemoryStore('local')
    crate.mems.set('local', local)
    await local
      .open()
      .write([
        put('spaces', spaceRow('local-6', '/Spaces/Notes', 1)),
        put('spaces', spaceRow('local-7', '/Spaces/Ideas', 1)),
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
      crate.mems.delete('local')
    }
  })
  test('carries the ids of what it kept into the account’s store, for each space’s first pass', async () => {
    crate.log.length = 0
    const local = new MemoryStore('local')
    crate.mems.set('local', local)
    const id = '3c'.repeat(16)
    await local
      .open()
      .write([
        put('spaces', spaceRow('local-1', '/Notes', 1)),
        put('entries', entryRow({ id, space_id: 'local-1', name: 'Plan.md' })),
      ])
    Object.assign(account, { user: { id: 'u2' } })
    await Promise.all([runner.dropLocal(), runner.start()])
    expect(crate.log).toContain('forget local')
    expect(crate.mems.has('local')).toBe(false)
    const [row] = await runner.engine!.core.store.read([get('meta', 'carried:/Notes')])
    expect(JSON.parse(String(row?.value))).toEqual({ 'Plan.md': id })
    await runner.stop()
    Object.assign(account, { user: null })
  })
  test('is handed the ids of what the account kept, signing out, and which account they came from', async () => {
    crate.log.length = 0
    const kept = new MemoryStore('u3')
    crate.mems.set('u3', kept)
    const id = '5f0c1d7e-2b8a-4c1e-9d3f-0a1b2c3d4e5f'
    await kept
      .open()
      .write([
        put('spaces', spaceRow('s3', '/Notes', 1)),
        put('entries', entryRow({ id, space_id: 's3', name: 'Plan.md' })),
      ])
    Object.assign(account, { user: { id: 'u3' } })
    await runner.start()
    await runner.signedOut('u3')
    Object.assign(account, { user: null })
    await runner.startLocal()
    const local = crate.mems.get('local')!
    const [ids, from] = await local.open().read([get('meta', 'carried:/Notes'), get('meta', 'from:/Notes')])
    expect(JSON.parse(String(ids?.value))).toEqual({ 'Plan.md': id })
    expect(JSON.parse(String(from?.value))).toEqual({ account: 'u3', ids: [id] })
    await runner.stop()
  })
  test('passes at once after a change to the tree, and only after the nudge after words (#2280)', async () => {
    const { workspace } = await import('../../workspace/src/api')
    workspace.changeSpaces(() => [{ id: 'w1', name: 'Notes', root: '/Notes' }])
    await runner.startLocal()
    await vi.waitFor(() => expect(runner.passing).toBe(false))
    await runner.wrote('/Notes/Plan.md')
    expect(runner.passing).toBe(false)
    await runner.follow({ op: 'removed', kind: 'file', path: '/Notes/Gone.md', root: '/Notes' })
    expect(runner.passing).toBe(true)
    await runner.stop()
    workspace.changeSpaces(() => [])
  })
})
