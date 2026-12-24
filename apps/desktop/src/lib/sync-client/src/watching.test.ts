import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { ONE, rootIdentity } from '../../platform/src/api'
import type { SpaceState } from './places'
import { type Bare, RootDisk } from './root-disk'
import type { EntryRow } from './store'
import { kept, scanned as scan, watchFolders as watchAll, type Watching } from './watching'

const withDisks = (how: Watching): Watching => {
  const world = how.engine.core.world as unknown as Bare
  for (const space of how.engine.core.spaces.values())
    Object.assign(space, {
      drives: () => [],
      disk: new RootDisk({ ...world, drives: true, rootIdentity }, space),
    })
  const missed = async (space: SpaceState, _known: unknown, unseen: readonly EntryRow[]) => {
    for (const { local_path } of unseen) {
      const path = `${space.row.root}/${local_path}`
      const absent = await space.disk.absent(path, ONE)
      if (absent) await how.engine.missing(path, absent)
    }
  }
  Object.assign(how.engine, { rooted: () => Promise.resolve(true), drive: () => Promise.resolve(true), missed })
  return how
}
const watchFolders = (how: Watching) => watchAll(withDisks(how))
const scanned = (how: Watching, root: string) => scan(withDisks(how), root)

const watch = vi.hoisted(() => ({ heard: (_news: unknown): void => undefined }))
const hears: Watching['hear'] = (heard) => {
  watch.heard = (news) => heard(news as Parameters<typeof heard>[0])
  return Promise.resolve(() => undefined)
}
const listing = vi.hoisted(() => ({ answer: (): Promise<unknown[]> => Promise.resolve([]) }))
beforeEach(() => {
  listing.answer = () => Promise.resolve([])
})
const roots = vi.hoisted(() => ({
  id: (_root: string): string | null => 'disk',
}))
vi.mock('../../crate/src/api', async (original) => ({
  ...(await original<typeof import('../../crate/src/api')>()),
  scanSpace: () => listing.answer(),
}))
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    if (command === 'root_identity') return Promise.resolve(roots.id(path) as T)
    return Promise.reject(new Error(`${command} is not here`))
  },
})
const ROOT = '/home/me/.local/share/so.orden.Orden/Spaces/Two'
const engine = {
  core: {
    world: { foldsCase: false, blobs: {} },
    spaces: new Map([['s', { row: { root: ROOT } }]]),
  },
} as unknown as Watching['engine']
describe('what the watch keeps', () => {
  test('a note in a space under a dotted folder: Linux’s own place for them', () => {
    expect(kept(engine, `${ROOT}/both.md`, false)).toBe(true)
  })
  test('what is dotted inside the space stays the app’s', () => {
    expect(kept(engine, `${ROOT}/.trash/both.md`, false)).toBe(false)
    expect(kept(engine, `${ROOT}/.hidden.md`, false)).toBe(false)
  })
  test('the copy of an account picture written beside a note is never sent up again', () => {
    const hash = 'ab'.repeat(32)
    expect(kept(engine, `${ROOT}/Trips/assets/${hash}.png`, false)).toBe(false)
    expect(kept(engine, `${ROOT}/Trips/assets/${hash}`, false)).toBe(false)
    expect(kept(engine, `${ROOT}/Trips/assets/${hash.slice(0, 16)}.png`, false)).toBe(true)
    expect(kept(engine, `${ROOT}/Trips/${hash}.png`, false)).toBe(true)
  })
})
const known: unknown = expect.anything()
describe('a launch scan', () => {
  const inside = 'shut/inside.md'
  const held = {
    id: 'n',
    deleted: false,
    kind: 'note',
    local_path: inside,
    mtime: 1,
    size: 1,
  }
  const gone = { ...held, id: 'g', local_path: 'gone.md' }
  const scanIt = async (there: boolean, removed = vi.fn(() => Promise.resolve())) => {
    const space = {
      id: 's',
      row: { root: ROOT },
      rootId: 'disk',
      entries: new Map([
        ['n', held],
        ['g', gone],
      ]),
      key: (path: string) => path,
      knownAt: () => null,
      paths: () => new Map(),
      wantedAt: () => [],
    }
    const how = {
      engine: {
        missing: removed,
        created: () => Promise.resolve(null),
        placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
        ownWork: () => false,
        isNews: () => Promise.resolve(true),
        core: {
          spaces: new Map([['s', space]]),
          world: {
            foldsCase: false,
            blobs: {},
            join: (root: string, path: string) => `${root}/${path}`,
            disk: { exists: () => Promise.resolve(there) },
          },
        },
      },
      ready: () => true,
    } as unknown as Watching
    await scanned(how, ROOT)
    return removed
  }
  test('nothing under a folder that would not list is a delete', async () => {
    listing.answer = () =>
      Promise.resolve([{ path: `${ROOT}/shut`, dir: true, size: 0, mtime: 0, id: null, unlisted: true }])
    const removed = await scanIt(false)
    expect(removed.mock.calls).toEqual([[`${ROOT}/gone.md`, known]])
  })
  test('a folder that listed empty, and an answer that a file is gone, still are', async () => {
    listing.answer = () => Promise.resolve([{ path: `${ROOT}/shut`, dir: true, size: 0, mtime: 0, id: null }])
    const removed = await scanIt(false)
    expect(removed.mock.calls).toEqual([
      [`${ROOT}/shut/inside.md`, known],
      [`${ROOT}/gone.md`, known],
    ])
  })
  test('nobody could look at the file: not a delete', async () => {
    listing.answer = () => Promise.resolve([])
    expect((await scanIt(true)).mock.calls).toEqual([])
  })
  test('a space that will not list deletes nothing', async () => {
    listing.answer = () => Promise.reject(new Error('would not list'))
    const removed = vi.fn(() => Promise.resolve())
    await expect(scanIt(false, removed)).rejects.toThrow('would not list')
    expect(removed).not.toHaveBeenCalled()
  })
})
describe('a whole scan of a space that is there', () => {
  const notes = (count: number) =>
    new Map(
      Array.from({ length: count }, (_, at) => [
        `${ROOT}/n${String(at)}.md`,
        { id: `n${String(at)}`, deleted: false, kind: 'note', local_path: `n${String(at)}.md`, mtime: 0, size: 0 },
      ]),
    )
  const listed = (paths: readonly string[]) => paths.map((path) => ({ path, dir: false, size: 0, mtime: 0, id: null }))
  const spaceOf = (entries: ReturnType<typeof notes>) => ({
    id: 's',
    row: { root: ROOT },
    rootId: 'disk',
    entries,
    key: (path: string) => path,
    knownAt: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
    paths: () => new Map(),
    wantedAt: () => [],
  })
  const engineOf = (space: ReturnType<typeof spaceOf>, on: { there: Set<string> }) => ({
    missing: vi.fn((path: string) => {
      space.entries.delete(path)
      return Promise.resolve()
    }),
    created: vi.fn(() => Promise.resolve()),
    foreign: vi.fn((_path: string) => Promise.resolve()),
    stamped: () => Promise.resolve(),
    placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
    entryAt: (path: string) => space.entries.get(path) ?? null,
    ownWork: () => false,
    isNews: () => Promise.resolve(true),
    core: {
      spaces: new Map([['s', space]]),
      mountSeen: () => Promise.resolve(),
      world: {
        foldsCase: false,
        blobs: {},
        join: (root: string, path: string) => `${root}/${path}`,
        disk: {
          exists: (path: string) => Promise.resolve(on.there.has(path)),
          look: () => Promise.resolve({ kind: 'text', text: 'words' }),
        },
      },
    },
  })
  test('hears all but an entry that could not be read, which is neither deleted nor made, only looked at again', async () => {
    const space = spaceOf(notes(3))
    const within = { ...space.entries.get(`${ROOT}/n0.md`), id: 'in', local_path: 'Shut/in.md' }
    space.entries.set(`${ROOT}/Shut/in.md`, within as never)
    space.entries.set(`${ROOT}/n0.md`, { ...space.entries.get(`${ROOT}/n0.md`), mtime: 5 } as never)
    const engine = engineOf(space, { there: new Set([`${ROOT}/n1.md`, `${ROOT}/New.md`]) })
    const unread = listed(['n0.md', 'Shut', 'Never seen.pdf'].map((name) => `${ROOT}/${name}`))
    listing.answer = () =>
      Promise.resolve([
        ...unread.map((one) => ({ ...one, unlisted: true })),
        { ...listed([`${ROOT}/n1.md`])[0], mtime: 7 },
        ...listed([`${ROOT}/New.md`]),
      ])
    await scanned({ engine, ready: () => true } as unknown as Watching, ROOT)
    expect(engine.missing.mock.calls.map(([path]) => path)).toEqual([`${ROOT}/n2.md`])
    expect(engine.foreign.mock.calls).toEqual([[`${ROOT}/n0.md`], [`${ROOT}/n1.md`]])
    expect(engine.created.mock.calls).toEqual([[`${ROOT}/New.md`, false, 'words']])
  })
})
describe('what is heard while a first pass runs', () => {
  const started = async (
    seen: { kind: 'text'; text: string } | { kind: 'unread' } = { kind: 'text', text: 'words' },
  ) => {
    const created = vi.fn(() => Promise.resolve())
    const tell = vi.fn()
    const entries = new Map()
    const space = {
      id: 's',
      row: { root: ROOT },
      rootId: 'disk',
      entries,
      key: (path: string) => path,
      knownAt: () => null,
      paths: () => new Map(),
      wantedAt: () => [],
    }
    let ready = false
    const watched = await watchFolders({
      engine: {
        created,
        placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
        entryAt: () => null,
        ownWork: () => false,
        isNews: () => Promise.resolve(true),
        core: {
          spaces: new Map([['s', space]]),
          world: {
            foldsCase: false,
            blobs: {},
            join: (root: string, path: string) => `${root}/${path}`,
            disk: {
              exists: () => Promise.resolve(true),
              look: () => Promise.resolve(seen),
            },
          },
        },
      },
      ready: () => ready,
      changed: () => undefined,
      hear: hears,
      tell,
    } as unknown as Watching)
    const hear = async (news: object) => {
      watch.heard({ root: ROOT, changes: [], scan: false, gone: false, ...news })
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    return { created, tell, watched, hear, passed: () => (ready = true) }
  }
  const file = { path: `${ROOT}/late.md`, dir: false, size: 5, mtime: 1, id: null }
  test('a note that does not read is made without words, to wait for them', async () => {
    const { created, watched, hear, passed } = await started({ kind: 'unread' })
    await hear({ changes: [{ kind: 'created', ...file }] })
    listing.answer = () => Promise.resolve([file])
    passed()
    watched.caughtUp('s')
    await vi.waitFor(() => expect(created).toHaveBeenCalledWith(file.path, false, undefined))
  })
  test('is read once it is over, not at the next launch', async () => {
    const { created, tell, watched, hear, passed } = await started()
    await hear({ scan: true })
    await hear({ changes: [{ kind: 'created', ...file }] })
    expect(created).not.toHaveBeenCalled()
    listing.answer = () => Promise.resolve([file])
    passed()
    tell.mockClear()
    watched.caughtUp('s')
    await vi.waitFor(() => expect(tell).toHaveBeenCalledWith({ root: ROOT, changes: [], scan: true, gone: false }))
    expect(created).toHaveBeenCalledWith(file.path, false, 'words')
    watched.stop()
  })
  test('a watch lost in the middle of it counts as well', async () => {
    const { created, watched, hear, passed } = await started()
    await hear({ scan: true })
    listing.answer = () => Promise.resolve([file])
    passed()
    watched.caughtUp('s')
    await vi.waitFor(() => expect(created).toHaveBeenCalledTimes(1))
    watched.stop()
  })
  test('nothing heard but the start of the watch: the pass read all of that', async () => {
    const { created, watched, hear, passed } = await started()
    await hear({ changes: [] })
    const asked = vi.fn(() => Promise.resolve([file]))
    listing.answer = asked
    passed()
    watched.caughtUp('s')
    await hear({ changes: [] })
    expect(asked).not.toHaveBeenCalled()
    expect(created).not.toHaveBeenCalled()
    watched.stop()
  })
})
describe('a rename another program makes', () => {
  const heardRename = async (from: string, to: string) => {
    const { providePort } = await import('@orden/contracts')
    const copied = vi.fn()
    providePort('sync.workspace', { copied, rootHolding: () => ROOT } as never)
    const space = {
      id: 's',
      row: { root: ROOT },
      rootId: 'disk',
      entries: new Map(),
      key: (path: string) => path,
      knownAt: () => null,
      paths: () => new Map(),
      wantedAt: () => [],
    }
    const watched = await watchFolders({
      engine: {
        created: () => Promise.resolve(),
        placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
        entryAt: () => null,
        ownWork: () => false,
        isNews: () => Promise.resolve(true),
        core: {
          spaces: new Map([['s', space]]),
          world: {
            foldsCase: false,
            blobs: {},
            join: (root: string, path: string) => `${root}/${path}`,
            disk: {
              exists: () => Promise.resolve(true),
              look: () => Promise.resolve({ kind: 'text', text: 'words' }),
            },
          },
        },
      },
      ready: () => true,
      changed: () => undefined,
      hear: hears,
      tell: () => undefined,
    } as unknown as Watching)
    watch.heard({
      root: ROOT,
      scan: false,
      gone: false,
      changes: [{ kind: 'renamed', from, path: to, dir: false, size: 1, mtime: 1, id: null }],
    })
    await vi.waitFor(() => expect(copied).toHaveBeenCalled())
    watched.stop()
    return copied
  }
  test('with something new already at the old name gives the moved note the old name’s lock', async () => {
    const copied = await heardRename(`${ROOT}/Diary.md`, `${ROOT}/Old/Diary.md`)
    expect(copied).toHaveBeenCalledWith(`${ROOT}/Diary.md`, `${ROOT}/Old/Diary.md`, ROOT, ROOT)
  })
  test('into a dotted folder gives the hidden note the lock it had', async () => {
    const copied = await heardRename(`${ROOT}/Diary.md`, `${ROOT}/.stash/Diary.md`)
    expect(copied).toHaveBeenCalledWith(`${ROOT}/Diary.md`, `${ROOT}/.stash/Diary.md`, ROOT, ROOT)
  })
})
describe('a note another program moves', () => {
  const OTHER = '/home/me/Spaces/Other'
  const hear = async (changes: unknown[], there: string[], count: number) => {
    const { providePort } = await import('@orden/contracts')
    const done: string[] = []
    const rootOf = (path: string) => (path.startsWith(OTHER) ? OTHER : ROOT)
    providePort('sync.workspace', {
      copied: (from: string, to: string) => void done.push(`copied ${from} ${to}`),
      rootHolding: rootOf,
    } as never)
    const spaceAt = (root: string) => ({
      id: root,
      row: { root },
      rootId: 'disk',
      entries: new Map(),
      key: (path: string) => path,
      knownAt: () => null,
      paths: () => new Map(),
      wantedAt: () => [],
    })
    const spaces = new Map([ROOT, OTHER].map((root) => [root, spaceAt(root)]))
    const watched = await watchFolders({
      engine: {
        missing: (path: string) => void done.push(`removed ${path}`),
        created: (path: string) => void done.push(`created ${path}`),
        moved: (from: string, to: string) => void done.push(`moved ${from} ${to}`),
        foreign: () => Promise.resolve(),
        placed: (path: string) => {
          const root = rootOf(path)
          return { space: spaces.get(root), path: path.slice(root.length + 1) }
        },
        entryAt: (path: string) => (there.includes(path) ? null : { id: path }),
        ownWork: () => false,
        isNews: () => Promise.resolve(true),
        core: {
          spaces,
          world: {
            foldsCase: false,
            blobs: {},
            join: (root: string, path: string) => `${root}/${path}`,
            disk: {
              exists: (path: string) => Promise.resolve(there.includes(path)),
              look: () => Promise.resolve({ kind: 'text', text: 'words' }),
            },
          },
        },
      },
      ready: () => true,
      changed: () => undefined,
      hear: hears,
      tell: () => undefined,
    } as unknown as Watching)
    watch.heard({ root: ROOT, scan: false, gone: false, changes })
    await vi.waitFor(() => expect(done.length).toBeGreaterThanOrEqual(count))
    watched.stop()
    return done
  }
  test('into a dotted folder gives it the lock before the note is let go of', async () => {
    const done = await hear(
      [
        {
          kind: 'renamed',
          from: `${ROOT}/Diary.md`,
          path: `${ROOT}/.trash/Diary.md`,
          dir: false,
          size: 1,
          mtime: 1,
          id: 'a',
        },
      ],
      [`${ROOT}/.trash/Diary.md`],
      2,
    )
    expect(done).toEqual([`copied ${ROOT}/Diary.md ${ROOT}/.trash/Diary.md`, `removed ${ROOT}/Diary.md`])
  })
  test('over a second note gives that note the lock before the first is let go of', async () => {
    const done = await hear(
      [
        { kind: 'removed', path: `${ROOT}/Diary.md`, dir: false, id: 'a' },
        { kind: 'modified', path: `${ROOT}/Todo.md`, dir: false, size: 1, mtime: 1, id: 'a' },
      ],
      [`${ROOT}/Todo.md`],
      3,
    )
    expect(done[0]).toBe(`copied ${ROOT}/Diary.md ${ROOT}/Todo.md`)
    expect(done).toContain(`removed ${ROOT}/Diary.md`)
  })
  test('into another space carries its lock there and is let go of and made anew', async () => {
    const done = await hear(
      [
        {
          kind: 'renamed',
          from: `${OTHER}/Diary.md`,
          path: `${ROOT}/Diary.md`,
          dir: false,
          size: 1,
          mtime: 1,
          id: 'a',
        },
      ],
      [`${ROOT}/Diary.md`],
      3,
    )
    expect(done).toEqual([
      `copied ${OTHER}/Diary.md ${ROOT}/Diary.md`,
      `removed ${OTHER}/Diary.md`,
      `created ${ROOT}/Diary.md`,
    ])
  })
})
describe('a space whose folder is gone', () => {
  const files = ['Plan.md', 'Trip/Days.md'].map((rel) => `${ROOT}/${rel}`)
  const watched = async (goes: 'before its removals are read' | 'while its removals are read') => {
    const on = { root: true, files: new Set(files), batches: 0 }
    roots.id = (root) => (root === ROOT && on.root ? 'disk' : null)
    const removed = vi.fn(() => Promise.resolve())
    const entries = new Map(
      files.map((path) => [
        path,
        { id: path, deleted: false, kind: 'note', local_path: path.slice(ROOT.length + 1), mtime: 0, size: 0 },
      ]),
    )
    const space = {
      id: 's',
      row: { root: ROOT },
      rootId: 'disk',
      entries,
      key: (path: string) => path,
      knownAt: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
      paths: () => new Map(),
      wantedAt: () => [],
    }
    const watching = await watchFolders({
      engine: {
        missing: removed,
        placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
        entryAt: (path: string) => entries.get(path) ?? null,
        ownWork: () => false,
        isNews: () => Promise.resolve(true),
        core: {
          spaces: new Map([['s', space]]),
          world: {
            foldsCase: false,
            blobs: {},
            join: (root: string, path: string) => `${root}/${path}`,
            disk: {
              exists: (path: string) => {
                const there = on.root && on.files.has(path)
                if (goes === 'while its removals are read' && !on.files.size) on.root = false
                return Promise.resolve(there)
              },
            },
          },
        },
      },
      ready: () => true,
      changed: () => (on.batches += 1),
      hear: hears,
      tell: () => undefined,
    } as unknown as Watching)
    const hear = async (news: object) => {
      const before = on.batches
      watch.heard({ root: ROOT, changes: [], scan: false, gone: false, ...news })
      await vi.waitFor(() => expect(on.batches).toBeGreaterThan(before))
    }
    const vanish = () => {
      on.files.clear()
      if (goes === 'before its removals are read') on.root = false
    }
    return { on, removed, watching, hear, vanish }
  }
  const removals = files.map((path) => ({ kind: 'removed', path, dir: false, id: null }))
  test('deletes nothing in the account whether it goes before or while its removals are read, and a scan once it is back deletes as before', async () => {
    for (const goes of ['before its removals are read', 'while its removals are read'] as const) {
      const { on, removed, watching, hear, vanish } = await watched(goes)
      vanish()
      await hear({ changes: removals })
      expect(on.root, goes).toBe(false)
      listing.answer = () => Promise.resolve([])
      await hear({ scan: true })
      expect(removed, goes).not.toHaveBeenCalled()
      on.root = true
      on.files.add(files[0] ?? '')
      listing.answer = () => Promise.resolve([{ path: files[0], dir: false, size: 0, mtime: 0, id: null }])
      await hear({ scan: true })
      expect(removed.mock.calls, goes).toEqual([[files[1], known]])
      watching.stop()
    }
  })
})
describe('a space whose folder came back', () => {
  const files = ['Plan.md', 'Idea.md', 'Old.md'].map((rel) => `${ROOT}/${rel}`)
  const cameBack = async (ready: { now: boolean }) => {
    const entries = new Map(
      files.map((path) => [
        path,
        { id: path, deleted: false, kind: 'note', local_path: path.slice(ROOT.length + 1), mtime: 0, size: 0 },
      ]),
    )
    const space = {
      id: 's',
      row: { root: ROOT },
      rootId: 'disk',
      entries,
      key: (path: string) => path,
      knownAt: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
      paths: () => new Map(),
      wantedAt: () => [],
    }
    const on = { batches: 0, there: new Set([files[0]]) }
    roots.id = () => 'disk'
    const removed = vi.fn(() => Promise.resolve())
    const watching = await watchFolders({
      engine: {
        missing: removed,
        created: () => Promise.resolve(),
        foreign: () => Promise.resolve(),
        placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
        entryAt: (path: string) => entries.get(path) ?? null,
        ownWork: () => false,
        isNews: () => Promise.resolve(true),
        core: {
          spaces: new Map([['s', space]]),
          world: {
            foldsCase: false,
            blobs: {},
            join: (root: string, path: string) => `${root}/${path}`,
            disk: {
              exists: (path: string) => Promise.resolve(on.there.has(path)),
              look: () => Promise.resolve({ kind: 'text', text: 'words' }),
            },
          },
        },
      },
      ready: () => ready.now,
      changed: () => (on.batches += 1),
      hear: hears,
      tell: () => undefined,
    } as unknown as Watching)
    listing.answer = () =>
      Promise.resolve([...on.there].map((path) => ({ path, dir: false, size: 0, mtime: 0, id: null })))
    const hear = async (news: object) => {
      const before = on.batches
      watch.heard({ root: ROOT, changes: [], scan: false, gone: false, ...news })
      await vi.waitFor(() => expect(on.batches).toBeGreaterThan(before))
    }
    return { space, on, removed, watching, hear }
  }
  test('the same folder, put behind until the space is caught up or not listed at first, has its deletes sent once it is listed', async () => {
    const ready = { now: false }
    const { on, removed, watching, hear } = await cameBack(ready)
    await hear({ scan: true })
    await hear({ scan: true })
    expect(removed).not.toHaveBeenCalled()
    ready.now = true
    const { answer } = listing
    listing.answer = () => Promise.reject(new Error('would not list'))
    const before = on.batches
    watching.caughtUp('s')
    await vi.waitFor(() => expect(on.batches).toBeGreaterThan(before))
    expect(removed).not.toHaveBeenCalled()
    listing.answer = answer
    await hear({ scan: true })
    expect(removed.mock.calls).toEqual([
      [files[1], known],
      [files[2], known],
    ])
    watching.stop()
  })
})
