import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { mustTake } from '@orden/contracts'
import { hash32 } from '@orden/sync-core'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { Engine } from '../../../sync-client/src/engine'
import { MemoryDisk } from '../../../sync-client/src/memory-disk'
import type { Disk, World } from '../../../sync-client/src/world'
import { webInvoke } from '../web/commands'
import { mountRows } from '../web/store'
import { InternalFolder } from './folder'
import { MemoryBytes } from './memory'
import { mountRoot } from './roots'
import { internalInvoke } from './route'
import { internalRows } from './rows'
import { noteOf } from '../../../sync-client/test/note-of'
import { noteRows, seededStore } from '../../../sync-client/test/sim-device'
import { testWorld, through } from '../../../sync-client/test/test-world'
import { overRead, saved } from '../../../../../test/look'

const watch = vi.hoisted(() => ({ scans: [] as string[] }))
vi.mock('../../../crate/src/api', () => ({
  scanSpace: (root: string) => {
    watch.scans.push(root)
    return Promise.resolve([])
  },
}))
const SPACE = 'sim'
const undo: (() => void)[] = []
afterEach(() => {
  for (const one of undo.splice(0)) one()
  watch.scans.length = 0
})
const settled = () => new Promise((resolve) => setTimeout(resolve, 30))
async function kept(root: string) {
  const bytes = new MemoryBytes()
  let keys = 0
  const folder = await InternalFolder.open(root, bytes, {
    now: () => 2000,
    key: () => `k${String((keys += 1))}`,
    foldsCase: true,
  })
  undo.push(mountRows(root, internalRows(folder, root)))
  undo.push(mountRoot({ root, web: root, folder }))
  return { bytes, folder }
}
const write = (path: string, content: string) => saved(webInvoke, path, content)
function commandsDisk(): Disk {
  return {
    async look(path) {
      const text = await webInvoke<string>('read_note', { path }).catch(() => null)
      if (text !== null) return { kind: 'text', text }
      return (await webInvoke<boolean>('path_exists', { path }).catch(() => true))
        ? { kind: 'unread' }
        : { kind: 'gone' }
    },
    write: async (path, text) => mustTake(path, await write(path, text)).now,
    keep: () => Promise.resolve(true),
    evicted: () => Promise.resolve(false),
    move: (from, to) => webInvoke('rename_note', { from, to, alone: true }),
    remove: (path) => overRead(webInvoke, 'delete_note', { path }),
    async rmdir(path) {
      if (await webInvoke('remove_empty_folder', { path })) throw new Error(`${path} is not empty`)
    },
    mkdir: (path) => webInvoke('create_folder', { path }),
    exists: (path) => webInvoke<boolean>('path_exists', { path }),
    goneFrom: (path, names) => webInvoke<string[]>('gone_from', { path, names }),
  }
}
async function device(account: ReferenceAccount, id: string, root: string, disk: Disk, over: Partial<World> = {}) {
  const rows = noteRows(SPACE, root, SEEDED, (note) => hash32(id, note))
  const store = await seededStore(id, rows)
  for (const { name, text } of SEEDED) await disk.write(`${root}/${name}`, text, { kind: 'gone' })
  const world = testWorld(disk, { account: through(account, id), ...over })
  return Engine.start(world, store.open())
}
async function watching(engine: Engine) {
  const { watchFolders } = await import('../../../sync-client/src/watching')
  const how = { ready: () => true, changed: () => undefined, hear: () => Promise.resolve(() => undefined) }
  const watched = await watchFolders({ engine, tell: () => undefined, ...how })
  await settled()
  return watched
}
describe('the engine over a space Orden keeps', () => {
  test('moves nothing for a rename another device made: the index alone, the same key', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const root = '/internal-e'
    const { bytes, folder } = await kept(root)
    const here = await device(account, 'd0', root, commandsDisk())
    const plan = SEEDED[0]
    if (!plan) throw new Error('no seed')
    const key = (await folder.at(plan.name))?.key
    const written = bytes.writes
    const there = new MemoryDisk()
    const other = await device(account, 'd1', '/device/space', there)
    await other.moving(`/device/space/${plan.name}`, '/device/space/Done/Goals.md', () =>
      there.move(`/device/space/${plan.name}`, '/device/space/Done/Goals.md'),
    )
    await other.pass(SPACE)
    await here.pass(SPACE)
    await here.pass(SPACE)
    expect((await folder.at('Done/Goals.md'))?.key).toBe(key)
    expect(await folder.at(plan.name)).toBeNull()
    expect(bytes.writes).toBe(written)
    expect(here.entryAt(`${root}/Done/Goals.md`)?.id).toBe(plan.id)
    expect(await webInvoke('read_note', { path: `${root}/Done/Goals.md` })).toBe(plan.text)
  })
  test('hears its folder in place of the crate: a file made, words written, a folder renamed', async () => {
    const { watchFolders } = await import('../../../sync-client/src/watching')
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const root = '/internal-w'
    await kept(root)
    const here = await device(account, 'd0', root, commandsDisk())
    const moves: string[] = []
    const watched = await watchFolders({
      engine: here,
      ready: () => true,
      changed: () => undefined,
      hear: () => Promise.resolve(() => undefined),
      tell: ({ changes }) => {
        for (const one of changes) if (one.kind === 'renamed') moves.push(`${one.from} -> ${one.path}`)
      },
    })
    await settled()
    expect(watch.scans).toEqual([])
    await write(`${root}/Work/Ideas.md`, 'eggs')
    await settled()
    const ideas = here.entryAt(`${root}/Work/Ideas.md`)
    expect(ideas?.kind).toBe('note')
    expect((await noteOf(here, ideas?.id ?? ''))?.text()).toBe('eggs')
    await write(`${root}/Work/Ideas.md`, 'eggs and ham')
    await settled()
    expect((await noteOf(here, ideas?.id ?? ''))?.text()).toBe('eggs and ham')
    await webInvoke('rename_note', { from: `${root}/Work`, to: `${root}/Done` })
    await settled()
    expect(here.entryAt(`${root}/Done/Ideas.md`)?.id).toBe(ideas?.id)
    expect(moves).toEqual([`${root}/Work -> ${root}/Done`])
    watched.stop()
  })
  test('keeps a note a program gives the name of a copied picture, until its file is removed under its own name', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const root = '/internal-c'
    const { folder } = await kept(root)
    const here = await device(account, 'd0', root, commandsDisk(), {
      rootIdentity: () => Promise.resolve('disk'),
      unshownIn: (path) => internalInvoke('unshown_in', { path }),
    })
    Object.assign(here.placed(`${root}/Goals.md`)?.space ?? {}, { rootId: 'disk' })
    const watched = await watching(here)
    const plan = SEEDED[0]?.name ?? ''
    const held = () => here.entryAt(`${root}/${plan}`)?.id
    await folder.move(plan, `assets/${'a'.repeat(64)}.md`)
    await settled()
    expect(held()).toBe(SEEDED[0]?.id)
    await folder.move(`assets/${'a'.repeat(64)}.md`, plan)
    await settled()
    expect(held()).toBe(SEEDED[0]?.id)
    await here.pass(SPACE)
    await folder.remove(plan)
    await settled()
    expect(held()).toBeUndefined()
    watched.stop()
  })
  test('is searched over its rows, and the held words follow every change', async () => {
    const { searchInternal } = await import('./search')
    const { parseQuery } = await import('@orden/scan/search/query')
    const root = 'C:\\Orden\\Plans'
    const { folder } = await kept('/internal-s')
    undo.push(mountRoot({ root, web: '/internal-s', folder }))
    await write('/internal-s/Work/Plan.md', 'ship the eggs')
    const hits = async (words: string) => {
      const found: string[] = []
      const query = parseQuery(words)
      await searchInternal(root, query, [], 50, ({ hits }) => found.push(...hits.map((hit) => hit.path)), [])
      return found
    }
    expect(await hits('eggs')).toEqual([`${root}\\Work\\Plan.md`])
    await write('/internal-s/Work/Plan.md', 'ship the ham')
    await settled()
    expect(await hits('eggs')).toEqual([])
    await webInvoke('rename_note', { from: '/internal-s/Work/Plan.md', to: '/internal-s/Ham.md' })
    await settled()
    expect(await hits('ham')).toEqual([`${root}\\Ham.md`])
    expect(await searchInternal('C:\\Elsewhere', parseQuery('ham'), [], 5, () => undefined, [])).toBeNull()
  })
  test("keeps the space's inbox as a document only its store holds: carried, never listed or walked", async () => {
    const { listInternal } = await import('./watch')
    const { searchInternal } = await import('./search')
    const { parseQuery } = await import('@orden/scan/search/query')
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const root = '/internal-i'
    const { folder, bytes } = await kept(root)
    const here = await device(account, 'd0', root, commandsDisk())
    const watched = await watching(here)
    await write(`${root}/.Inbox.md`, '- [ ] buy kumquats')
    await settled()
    const inbox = await folder.at('.Inbox.md')
    expect(await bytes.readText(inbox?.key ?? '')).toBe('- [ ] buy kumquats')
    expect(here.entryAt(`${root}/.Inbox.md`)?.kind).toBe('note')
    expect((await listInternal(root))?.map((one) => one.path)).toContain(`${root}/.Inbox.md`)
    const tree = await webInvoke<{ children: { name: string }[] }>('read_tree', { root })
    expect(tree.children.map((one) => one.name)).not.toContain('.Inbox.md')
    const links = await webInvoke<{ notes: { path: string }[] }>('scan_links', { root })
    expect(links.notes.map((one) => one.path)).not.toContain('.Inbox.md')
    const walked: string[] = []
    await searchInternal(
      root,
      parseQuery('kumquats'),
      [],
      9,
      ({ hits }) => walked.push(...hits.map((one) => one.path)),
      [],
    )
    expect(walked).toEqual([])
    watched.stop()
  })
  test('does not have the crate scan a kept space the launch has not mounted yet', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const root = '/spaces/.orden/Later/Later'
    const here = await device(account, 'd0', root, new MemoryDisk())
    const watched = await watching(here)
    expect(watch.scans).toEqual([])
    watched.stop()
  })
})
