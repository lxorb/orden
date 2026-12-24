import '../../sync-ports'
import { needPort, type Read } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { prompt } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { runner } from './api'
import { recoverLost, settleFiles } from './files'
import { settleDisk } from './pass'
import { MemoryDisk } from './memory-disk'
import { SpaceState, Unsent } from './places'
import type { EntryRow } from './store'
import { entryRow, spaceRow } from '../test/sim-device'

const ROOT = '/r'
function row(id: string, name: string, local: string, key: string): EntryRow {
  return entryRow({ id, kind: 'file', name, local_path: local, file_key: key, written_hash: local ? key : null })
}
function fixture(bytes: string, role = 'owner') {
  const disk = new MemoryDisk()
  disk.hashed = (one) => `hash:${new TextDecoder().decode(one)}`
  disk.folders.add(ROOT)
  const encoded = new TextEncoder().encode(bytes)
  void disk.writeBytes(`${ROOT}/App.application`, encoded)
  const entry = row('a', 'App.application', '', `hash:${bytes}`)
  const said: string[] = []
  const downs: string[] = []
  const sent: string[] = []
  const answers: { replaced: unknown } = { replaced: { ok: true, seq: 2 } }
  const world = {
    disk,
    platform: 'linux',
    foldsCase: false,
    now: () => 1000,
    random: () => 0,
    join: (root: string, path: string) => `${root}/${path}`,
    blobs: {
      read: (path: string) => disk.readBytes(path),
      write: (path: string, one: Uint8Array, was: Read) => disk.writeBytes(path, one, was),
      hash: (one: Uint8Array) => Promise.resolve(disk.hashed(one)),
      down: (_space: string, id: string) => {
        downs.push(id)
        return Promise.resolve(new TextEncoder().encode(entry.file_key?.slice('hash:'.length)))
      },
      up: (hash: string) => {
        sent.push(`up ${hash}`)
        return Promise.resolve(true)
      },
      replace: (_space: string, id: string, hash: string) => {
        sent.push(`replace ${id} ${hash}`)
        return Promise.resolve(answers.replaced)
      },
    },
  }
  const space = new SpaceState(spaceRow('s', ROOT, 9, role), [entry], [], 'd', world as never)
  const held = new Set<string>()
  const core = {
    touched: new Unsent(),
    refusedBytes: new Map(),
    stampWaiting: new Map(),
    unread: new Map(),
    unsyncedTold: new Set(),
    by: new Map(),
    events: { said: (words: string) => said.push(words) },
    isHeld: (id: string) => held.has(id),
    hasPending: () => false,
    inHand: new Set<string>(),
    forget: () => undefined,
    letGo: () => undefined,
    holdBlob: (id: string) => held.add(id),
    commit: () => Promise.resolve(),
    world,
  }
  return { disk, entry, space, core, downs, held, sent, answers, said }
}
describe('a file at the place its own entry wants, with no entry holding it', () => {
  test('is that entry’s file, not a stranger the next scan names " 2" (#1630)', async () => {
    const { entry, space, core, downs, held } = fixture('{"v":1}')
    space.put(entry, { file_key: 'hash:{"v":1}' })
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    expect(entry.local_path).toBe('App.application')
    expect(entry.written_hash).toBe('hash:{"v":1}')
    expect(space.knownAt('App.application')).toBe(entry)
    expect(space.awaitedAt('App.application')).toBeNull()
    expect(downs).toEqual([])
    expect(held.size).toBe(0)
  })
  test('with other bytes is left alone, to be kept beside it as a file of its own', async () => {
    const { entry, space, core, downs, held } = fixture('{"v":1, "host":"other"}')
    space.put(entry, { file_key: 'hash:{"v":1}' })
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    expect(entry.local_path).toBe('')
    expect(held.size).toBe(0)
    expect(downs).toEqual([])
  })
  test('is awaited by its entry until then, so a scan makes no second one', () => {
    const { space } = fixture('{"v":1}')
    expect(space.awaitedAt('App.application')?.id).toBe('a')
    expect(space.awaitedAt('Other.application')).toBeNull()
  })
})
describe('a file changed on another device', () => {
  test('is not replaced by bytes that are not the ones the account named', async () => {
    const { disk, entry, space, core } = fixture('old')
    space.put(entry, { local_path: 'App.application', written_hash: 'hash:old', file_key: 'hash:new' })
    core.world.blobs.down = () => Promise.resolve(new TextEncoder().encode('older'))
    const room = { full: false, unanswered: new Map<string, string>() }
    expect(await settleFiles(core as never, space, () => true, room)).toBe(true)
    expect(disk.hashed(disk.bytes.get(`${ROOT}/App.application`) ?? new Uint8Array())).toBe('hash:old')
    expect(entry.file_key).toBe('hash:new')
    expect([...room.unanswered]).toEqual([['a', 'hash:new']])
  })
  test('is not written over a change made here while its bytes come down', async () => {
    const { disk, entry, space, core, held } = fixture('old')
    space.put(entry, { local_path: 'App.application', written_hash: 'hash:old', file_key: 'hash:new' })
    const down = core.world.blobs.down
    core.world.blobs.down = async (spaceId: string, id: string) => {
      await disk.writeBytes(`${ROOT}/App.application`, new TextEncoder().encode('edited here'))
      return down(spaceId, id)
    }
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    const kept = await disk.readBytes(`${ROOT}/App.application`)
    expect(new TextDecoder().decode(kept ?? new Uint8Array())).toBe('edited here')
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    expect(held.has('a')).toBe(true)
  })
  test('is not put back once a person deleted it while its bytes came down', async () => {
    const { disk, entry, space, core } = fixture('mine')
    space.put(entry, { local_path: 'App.application', written_hash: 'hash:mine', file_key: 'hash:theirs' })
    const { down } = core.world.blobs
    core.world.blobs.down = async (spaceId: string, id: string) => {
      await disk.remove(`${ROOT}/App.application`)
      space.put(entry, { local_path: '' })
      const op = { op: 'd.1', t: 'delete', id: 'a', seen: 9 } as const
      const row = { space_id: 's', op_id: op.op, op: new Uint8Array(), seen: 9, made_at: 1 }
      space.outbox = [{ row, record: { t: 'op', op } }]
      space.changed()
      return down(spaceId, id)
    }
    await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })
    expect([...disk.bytes.keys()]).toEqual([])
    expect(entry.local_path).toBe('')
  })
  test.each(['no row yet', 'a row of its own'])(
    'nor is a file the person put back then taken for it, with %s',
    async (how) => {
      const { disk, entry, space, core } = fixture('mine')
      space.put(entry, { local_path: 'App.application', written_hash: 'hash:mine', file_key: 'hash:theirs' })
      const { down } = core.world.blobs
      core.world.blobs.down = async (spaceId: string, id: string) => {
        const op = { op: 'd.1', t: 'delete', id: 'a', seen: 9 } as const
        const row = { space_id: 's', op_id: op.op, op: new Uint8Array(), seen: 9, made_at: 1 }
        space.put(entry, { local_path: '' })
        space.outbox = [{ row, record: { t: 'op', op } }]
        await disk.remove(`${ROOT}/App.application`)
        await disk.writeBytes(`${ROOT}/App.application`, new TextEncoder().encode('theirs'))
        if (how === 'a row of its own') space.add({ ...entry, id: 'b', local_path: 'App.application' })
        space.changed()
        return down(spaceId, id)
      }
      await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })
      await settleDisk(core as never, space)
      expect([...disk.bytes.keys()]).toEqual([`${ROOT}/App.application`])
      expect(entry.local_path).toBe('')
    },
  )
  test('nor over a file another program puts at its place while its bytes come down', async () => {
    const { disk, entry, space, core } = fixture('old')
    await disk.remove(`${ROOT}/App.application`)
    const down = core.world.blobs.down
    core.world.blobs.down = async (spaceId: string, id: string) => {
      await disk.writeBytes(`${ROOT}/App.application`, new TextEncoder().encode('made here'))
      return down(spaceId, id)
    }
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    const kept = await disk.readBytes(`${ROOT}/App.application`)
    expect(new TextDecoder().decode(kept ?? new Uint8Array())).toBe('made here')
    expect(entry.written_hash).not.toBe('hash:old')
  })
  test.each(['', 'App.application'])('nor over one put there after the last look, held at "%s"', async (held) => {
    const { disk, entry, space, core } = fixture('old')
    space.put(entry, { local_path: held, file_key: 'hash:from the account' })
    await disk.remove(`${ROOT}/App.application`)
    const write = core.world.blobs.write
    core.world.blobs.write = async (path, one, was) => {
      await disk.writeBytes(path, new TextEncoder().encode('made here'))
      return write(path, one, was)
    }
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    const kept = await disk.readBytes(`${ROOT}/App.application`)
    expect(new TextDecoder().decode(kept ?? new Uint8Array())).toBe('made here')
    expect(entry.written_hash).not.toBe('hash:from the account')
  })
})
describe('a file changed on another device, in a space whose folder is not there', () => {
  test('is not brought down while it is away, and is written at a later pass once it is back', async () => {
    const { disk, entry, space, core, downs } = fixture('old')
    space.put(entry, { local_path: 'App.application', written_hash: 'hash:old', file_key: 'hash:new' })
    const on = { there: false }
    Object.assign(space, { rootId: 'disk' })
    Object.assign(core.world, { drives: true, rootIdentity: () => Promise.resolve(on.there ? 'disk' : null) })
    const room = { full: false, unanswered: new Map() }
    expect(await settleFiles(core as never, space, () => true, room)).toBe(true)
    expect(downs).toEqual([])
    on.there = true
    expect(await settleFiles(core as never, space, () => true, room)).toBe(true)
    expect(downs).toEqual(['a'])
    const written = await disk.readBytes(`${ROOT}/App.application`)
    expect(new TextDecoder().decode(written ?? new Uint8Array())).toBe('new')
  })
})
describe('a look for files the account lost, in a space whose folder is not there', () => {
  test('is not made while it is away, and is made once it is back', async () => {
    const { entry, space, core } = fixture('{"v":1}')
    space.put(entry, { local_path: 'App.application', file_key: 'hash:{"v":1}', written_hash: 'hash:{"v":1}' })
    const asked: string[][] = []
    const on = { there: false }
    Object.assign(space, { rootId: 'disk' })
    Object.assign(core.world.blobs, {
      have: (_space: string, hashes: string[]) => {
        asked.push(hashes)
        return Promise.resolve(new Set(hashes))
      },
    })
    Object.assign(core.world, { drives: true, rootIdentity: () => Promise.resolve(on.there ? 'disk' : null) })
    const room = { full: false, unanswered: new Map() }
    expect(await recoverLost(core as never, space, () => true, room)).toBe(true)
    expect(asked).toEqual([])
    on.there = true
    expect(await recoverLost(core as never, space, () => true, room)).toBe(true)
    expect(asked).toEqual([['hash:{"v":1}']])
  })
})
describe('a file changed here in a space this account can only read', () => {
  function changed(role: string) {
    const made = fixture('old', role)
    made.space.put(made.entry, { local_path: 'App.application', written_hash: 'hash:old' })
    void made.disk.writeBytes(`${ROOT}/App.application`, new TextEncoder().encode('edited here'))
    made.core.touched.add('a')
    const trashed: string[] = []
    const remove = made.disk.remove.bind(made.disk)
    made.disk.remove = (path: string) => {
      trashed.push(path)
      return remove(path)
    }
    return { ...made, trashed }
  }
  const text = async (disk: MemoryDisk, path: string) =>
    new TextDecoder().decode((await disk.readBytes(path)) ?? new Uint8Array())
  test('sends nothing, goes to the trash, says so, and the account’s file comes back', async () => {
    const { disk, space, core, downs, sent, trashed, said } = changed('read')
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    expect(sent).toEqual([])
    expect(trashed).toEqual([`${ROOT}/App.application`])
    expect(await text(disk, `${ROOT}/App.application`)).toBe('old')
    expect(downs).toEqual(['a'])
    expect(said).toEqual(['You can only read this space, so your change to App went to Recently deleted'])
  })
  test('and when the account refuses it before this device knew, it is said all the same', async () => {
    const { disk, space, core, sent, answers, trashed, said } = changed('write')
    answers.replaced = { refused: 'role' }
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    expect(sent).toEqual(['up hash:edited here', 'replace a hash:edited here'])
    expect(trashed).toEqual([`${ROOT}/App.application`])
    expect(await text(disk, `${ROOT}/App.application`)).toBe('old')
    expect(said).toHaveLength(1)
  })
})
describe('a file changed here whose bytes the account says it lacks', () => {
  test('is tried again, not dropped', async () => {
    const { disk, entry, space, core, answers } = fixture('old', 'write')
    space.put(entry, { local_path: 'App.application', written_hash: 'hash:old' })
    await disk.writeBytes(`${ROOT}/App.application`, new TextEncoder().encode('edited here'))
    answers.replaced = { lost: true }
    core.touched.add('a')
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    expect(core.touched.has('a')).toBe(true)
  })
})
test('a file changed here counts as unsent, so signing out asks first, until the account has what is on the disk (lxorb/orden-issues#2376)', async () => {
  const { disk, entry, space, core: bare, sent } = fixture('first', 'write')
  Object.assign(entry, { local_path: 'App.application', file_key: 'hash:old', written_hash: 'hash:old' })
  const core = Object.assign(bare, { spaces: new Map([['s', space]]), firsts: new Set(['s']) })
  const save = (words: string) => disk.writeBytes(`${ROOT}/App.application`, new TextEncoder().encode(words))
  const pass = () => settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })
  const asked = vi.spyOn(prompt, 'choose').mockResolvedValue('stay')
  const kept = vi.spyOn(needPort('sync.workspace'), 'lookSpace').mockResolvedValue([])
  workspace.changeSpaces(() => [{ id: '1', name: 'r', root: ROOT }])
  runner.runs({ core, waiting: () => false, stop: () => undefined } as never)
  const { up } = core.world.blobs
  core.world.blobs.up = async (hash) => {
    expect(await runner.sentBeforeLeaving()).toBe(false)
    if (hash === 'hash:first') await save('second, which nobody reports')
    return up(hash)
  }
  core.touched.add('a')
  await pass()
  expect(await runner.sentBeforeLeaving()).toBe(false)
  const look = disk.look.bind(disk)
  let looks = 0
  disk.look = async (path) => {
    const seen = await look(path)
    looks += 1
    if (looks === 2) {
      await save('third, reported as the last look ends')
      core.touched.add('a')
    }
    return seen
  }
  await pass()
  expect(await runner.sentBeforeLeaving()).toBe(false)
  await pass()
  expect(await runner.sentBeforeLeaving()).toBe(true)
  expect(sent.at(-1)).toBe('replace a hash:third, reported as the last look ends')
  kept.mockRestore()
  asked.mockRestore()
})
describe('a file changed here whose delete is heard from the account (#2247)', () => {
  function heard(bytes: string) {
    const made = fixture(bytes, 'write')
    const old = { local_path: 'App.application', written_hash: 'hash:old', file_key: 'hash:old' }
    made.space.put(made.entry, { ...old, deleted: true })
    made.core.touched.add('a')
    return made
  }
  const read = async (disk: MemoryDisk) => {
    const bytes = await disk.readBytes(`${ROOT}/App.application`)
    return bytes ? new TextDecoder().decode(bytes) : null
  }
  test('stays on the disk and goes up, which brings it back on the account', async () => {
    const { disk, entry, space, core, sent } = heard('edited here')
    await settleDisk(core as never, space, true)
    expect(await read(disk)).toBe('edited here')
    expect(entry.local_path).toBe('App.application')
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    expect(sent).toEqual(['up hash:edited here', 'replace a hash:edited here'])
    expect(entry.file_key).toBe('hash:edited here')
    await settleDisk(core as never, space, true)
    expect(await read(disk)).toBe('edited here')
  })
  test('that the account has let go of for good stays on the disk', async () => {
    const { disk, space, core, answers } = heard('edited here')
    answers.replaced = { gone: true }
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    await settleDisk(core as never, space, true)
    expect(await read(disk)).toBe('edited here')
  })
  test('with the bytes it had is taken off the disk, as the delete said', async () => {
    const { disk, entry, space, core, sent } = heard('old')
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    expect(sent).toEqual([])
    await settleDisk(core as never, space, true)
    expect(await read(disk)).toBeNull()
    expect(entry.local_path).toBe('')
  })
})
describe('a file that comes down into a folder not yet where the app shows it (lxorb/orden-issues#2080)', () => {
  test('lands in that folder and makes no folder nobody holds', async () => {
    const { disk, entry, core } = fixture('x')
    await disk.remove(`${ROOT}/App.application`)
    await disk.mkdir(`${ROOT}/Work`)
    const folder = { ...row('w', 'Plans', 'Work', ''), kind: 'folder', file_key: null, written_hash: null }
    Object.assign(entry, { parent: 'w' })
    const space = new SpaceState(spaceRow('s', ROOT, 9), [folder, entry], [], 'd', core.world as never)
    expect(await settleFiles(core as never, space, () => true, { full: false, unanswered: new Map() })).toBe(true)
    expect(entry.local_path).toBe('Work/App.application')
    expect([...disk.folders].sort()).toEqual([ROOT, `${ROOT}/Work`])
  })
})
