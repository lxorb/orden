import { providePort, type SyncHostPort } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import type { Engine } from './engine'
import { scanned, kept, watchFolders, type Watching } from './watching'

const watch = vi.hoisted(() => ({ heard: (_news: unknown): void => undefined }))
const listing = vi.hoisted(() => ({ answer: (): Promise<unknown[]> => Promise.resolve([]) }))
const roots = vi.hoisted(() => ({
  there: (_root: string): boolean => true,
  mounted: (_root: string): boolean | null => false,
}))
vi.mock('../../crate/src/api', async (original) => ({
  ...(await original<typeof import('../../crate/src/api')>()),
  scanSpace: () => listing.answer(),
  watchSpaces: (_roots: string[], heard: (news: unknown) => void) => {
    watch.heard = heard
    return Promise.resolve()
  },
}))
const host: Pick<SyncHostPort, 'invokeArriving'> = {
  invokeArriving: <T>(command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    if (command === 'root_there') return Promise.resolve(roots.there(path) as T)
    if (command === 'root_mounted') return Promise.resolve(roots.mounted(path) as T)
    return Promise.reject(new Error(`${command} is not here`))
  },
}
providePort('sync.host', host as SyncHostPort)
const ROOT = '/home/me/.local/share/so.orden.Orden/Spaces/Two'
const engine = {
  core: {
    world: { foldsCase: false, blobs: {} },
    spaces: new Map([['s', { row: { root: ROOT } }]]),
  },
} as unknown as Engine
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
      unknown: null,
      entries: new Map([
        ['n', held],
        ['g', gone],
      ]),
      key: (path: string) => path,
      at: () => null,
      paths: () => new Map(),
      wantedAt: () => [],
    }
    const how = {
      engine: {
        removed,
        created: () => Promise.resolve(null),
        placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
        ownWork: () => false,
        core: {
          spaces: new Map([['s', space]]),
          mountSeen: () => Promise.resolve(),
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
    expect(removed.mock.calls).toEqual([[`${ROOT}/gone.md`]])
  })
  test('a folder that listed empty, and an answer that a file is gone, still are', async () => {
    listing.answer = () => Promise.resolve([{ path: `${ROOT}/shut`, dir: true, size: 0, mtime: 0, id: null }])
    const removed = await scanIt(false)
    expect(removed.mock.calls).toEqual([[`${ROOT}/shut/inside.md`], [`${ROOT}/gone.md`]])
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
    unknown: null as { all: boolean; ids: Set<string> } | null,
    mounted: false,
    entries,
    key: (path: string) => path,
    at: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
    paths: () => new Map(),
    wantedAt: () => [],
  })
  const engineOf = (space: ReturnType<typeof spaceOf>, on: { there: Set<string> }) => ({
    removed: vi.fn((path: string) => {
      space.entries.delete(path)
      return Promise.resolve()
    }),
    created: vi.fn(() => Promise.resolve()),
    foreign: vi.fn((_path: string) => Promise.resolve()),
    stamped: () => Promise.resolve(),
    placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
    entryAt: (path: string) => space.entries.get(path) ?? null,
    ownWork: () => false,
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
  test('deletes what it did not find only when it found most of the space or missed fewer than ten, and otherwise leaves every one of them alone', async () => {
    for (const count of [1, 2, 9, 10, 11, 19, 20, 21, 40]) {
      for (let found = 0; found <= count; found += 1) {
        const space = spaceOf(notes(count))
        const on = { there: new Set([...space.entries.keys()].slice(0, found)) }
        const engine = engineOf(space, on)
        listing.answer = () => Promise.resolve(listed([...on.there]))
        await scanned({ engine, ready: () => true } as unknown as Watching, ROOT)
        const missed = count - found
        const deletes = missed < 10 || found * 2 > count
        const said = `${String(found)} of ${String(count)} found`
        expect(engine.removed.mock.calls.length, said).toBe(deletes ? missed : 0)
        expect(space.unknown?.ids.size ?? 0, said).toBe(deletes ? 0 : missed)
      }
    }
  })
  test('that misses many while the folder comes back leaves the come-back nothing known in it', async () => {
    const space = spaceOf(notes(12))
    const on = { there: new Set<string>() }
    listing.answer = () => {
      space.unknown = { all: true, ids: new Set() }
      return Promise.resolve(listed([]))
    }
    await scanned({ engine: engineOf(space, on), ready: () => true } as unknown as Watching, ROOT)
    expect(space.unknown?.all).toBe(true)
  })
  test('after it missed many, one found later is taken in as itself and one heard to go is deleted, and no later scan deletes the rest', async () => {
    const space = spaceOf(notes(12))
    const files = [...space.entries.keys()]
    const on = { there: new Set<string>(), batches: 0 }
    const engine = engineOf(space, on)
    const watching = await watchFolders({
      engine,
      ready: () => true,
      changed: () => (on.batches += 1),
    } as unknown as Watching)
    listing.answer = () => Promise.resolve(listed([...on.there]))
    const hear = async (news: object) => {
      const before = on.batches
      watch.heard({ root: ROOT, changes: [], scan: false, gone: false, ...news })
      await vi.waitFor(() => expect(on.batches).toBeGreaterThan(before))
    }
    await hear({ scan: true })
    expect(engine.removed, 'a restore under way at the start').not.toHaveBeenCalled()
    for (const path of files.slice(0, 4)) on.there.add(path)
    await hear({ scan: true })
    expect(engine.foreign.mock.calls.map(([path]) => path)).toEqual(files.slice(0, 4))
    expect(engine.created).not.toHaveBeenCalled()
    await hear({ changes: [{ kind: 'removed', path: files[11], dir: false, size: 0, mtime: 0, id: null }] })
    expect(engine.removed.mock.calls).toEqual([[files[11]]])
    for (const path of files.slice(0, 7)) on.there.add(path)
    await hear({ scan: true })
    expect(engine.removed.mock.calls, 'most of it is found now, and what is still missing waits').toEqual([[files[11]]])
    const left = [...space.entries.values()].filter((entry) => space.unknown?.ids.has(entry.id))
    expect(left.map((entry) => entry.id).sort()).toEqual(['n10', 'n7', 'n8', 'n9'])
    watching.stop()
  })
})
describe('what is heard while a first pass runs', () => {
  const started = async (
    seen: { kind: 'text'; text: string } | { kind: 'unread' } = { kind: 'text', text: 'words' },
  ) => {
    const created = vi.fn(() => Promise.resolve())
    const entries = new Map()
    const space = {
      id: 's',
      row: { root: ROOT },
      unknown: null,
      entries,
      key: (path: string) => path,
      at: () => null,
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
        core: {
          spaces: new Map([['s', space]]),
          mountSeen: () => Promise.resolve(),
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
    } as unknown as Watching)
    const hear = async (news: object) => {
      watch.heard({ root: ROOT, changes: [], scan: false, gone: false, ...news })
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    return { created, watched, hear, passed: () => (ready = true) }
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
    const { created, watched, hear, passed } = await started()
    await hear({ scan: true })
    await hear({ changes: [{ kind: 'created', ...file }] })
    expect(created).not.toHaveBeenCalled()
    listing.answer = () => Promise.resolve([file])
    passed()
    watched.caughtUp('s')
    await vi.waitFor(() => expect(created).toHaveBeenCalledWith(file.path, false, 'words'))
    watched.stop()
  })
  test('a watch lost in the middle of it counts as well', async () => {
    const { created, watched, hear, passed } = await started()
    await hear({ scan: true })
    await hear({ scan: true })
    listing.answer = () => Promise.resolve([file])
    passed()
    watched.caughtUp('s')
    await vi.waitFor(() => expect(created).toHaveBeenCalledTimes(1))
    watched.stop()
  })
  test('nothing heard but the start of the watch: the pass read all of that', async () => {
    const { created, watched, hear, passed } = await started()
    await hear({ scan: true })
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
      unknown: null,
      entries: new Map(),
      key: (path: string) => path,
      at: () => null,
      paths: () => new Map(),
      wantedAt: () => [],
    }
    const watched = await watchFolders({
      engine: {
        created: () => Promise.resolve(),
        placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
        entryAt: () => null,
        ownWork: () => false,
        core: {
          spaces: new Map([['s', space]]),
          mountSeen: () => Promise.resolve(),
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
      unknown: null,
      entries: new Map(),
      key: (path: string) => path,
      at: () => null,
      paths: () => new Map(),
      wantedAt: () => [],
    })
    const spaces = new Map([ROOT, OTHER].map((root) => [root, spaceAt(root)]))
    const watched = await watchFolders({
      engine: {
        removed: (path: string) => void done.push(`removed ${path}`),
        created: (path: string) => void done.push(`created ${path}`),
        moved: (from: string, to: string) => void done.push(`moved ${from} ${to}`),
        foreign: () => Promise.resolve(),
        placed: (path: string) => {
          const root = rootOf(path)
          return { space: spaces.get(root), path: path.slice(root.length + 1) }
        },
        entryAt: (path: string) => (there.includes(path) ? null : { id: path }),
        ownWork: () => false,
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
    roots.there = (root) => root === ROOT && on.root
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
      unknown: null,
      entries,
      key: (path: string) => path,
      at: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
      paths: () => new Map(),
      wantedAt: () => [],
    }
    const watching = await watchFolders({
      engine: {
        removed,
        placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
        entryAt: (path: string) => entries.get(path) ?? null,
        ownWork: () => false,
        core: {
          spaces: new Map([['s', space]]),
          mountSeen: () => Promise.resolve(),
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
      expect(removed.mock.calls, goes).toEqual([[files[1]]])
      watching.stop()
    }
  })
})
describe('a space whose folder is a mount point', () => {
  const files = ['Plan.md', 'Trip/Days.md', 'Idea.md', 'Old.md'].map((rel) => `${ROOT}/${rel}`)
  const listed = (paths: readonly string[]) => paths.map((path) => ({ path, dir: false, size: 0, mtime: 0, id: null }))
  const looked = (known: readonly string[]) => {
    const on: { mounted: boolean | null } = { mounted: true }
    roots.there = (root) => root === ROOT
    roots.mounted = (root) => (root === ROOT ? on.mounted : false)
    const removed = vi.fn(() => Promise.resolve())
    const entries = new Map<string, object>()
    const know = (paths: readonly string[]) => {
      for (const path of paths) {
        entries.set(path, {
          id: path,
          deleted: false,
          kind: 'note',
          local_path: path.slice(ROOT.length + 1),
          mtime: 0,
          size: 0,
        })
      }
    }
    know(known)
    const space = {
      id: 's',
      row: { root: ROOT },
      unknown: null,
      mounted: false,
      entries,
      key: (path: string) => path,
      at: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
    }
    const how = {
      engine: {
        removed,
        ownWork: () => false,
        core: {
          spaces: new Map([['s', space]]),
          mountSeen: (one: typeof space, mounted: boolean) => {
            one.mounted = mounted
            return Promise.resolve()
          },
          world: {
            foldsCase: false,
            blobs: {},
            join: (root: string, path: string) => `${root}/${path}`,
            disk: { exists: () => Promise.resolve(false) },
          },
        },
      },
      ready: () => true,
    } as unknown as Watching
    const look = async (paths: readonly string[]) => {
      listing.answer = () => Promise.resolve(listed(paths))
      await scanned(how, ROOT)
    }
    return { on, removed, space, know, look }
  }
  test('deletes nothing when it is looked at unmounted, and is a plain folder again only once a look finds most of its files', async () => {
    const { on, removed, space, look } = looked(files)
    await look(files)
    expect(space.mounted).toBe(true)
    on.mounted = false
    await look([])
    expect(removed).not.toHaveBeenCalled()
    expect(space.mounted, 'an empty look takes nothing away').toBe(true)
    await look(files.slice(2))
    expect(removed, 'half its files is not most').not.toHaveBeenCalled()
    expect(space.mounted).toBe(true)
    await look(files.slice(1))
    expect(space.mounted, 'its files are there in a plain folder now').toBe(false)
    expect(removed.mock.calls).toEqual([[files[0]]])
  })
  test('made on a mount, it is a mount point from its first look, before it holds a file', async () => {
    const { on, removed, space, know, look } = looked([])
    await look([])
    expect(space.mounted).toBe(true)
    know(files)
    on.mounted = false
    await look([])
    expect(removed).not.toHaveBeenCalled()
  })
  test('a look that cannot tell whether it is a mount point changes nothing about it', async () => {
    const { on, removed, space, look } = looked(files)
    await look(files)
    on.mounted = null
    await look(files)
    expect(space.mounted).toBe(true)
    on.mounted = false
    await look([])
    expect(removed).not.toHaveBeenCalled()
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
      unknown: null as { all: boolean; ids: Set<string> } | null,
      mounted: false,
      entries,
      key: (path: string) => path,
      at: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
      paths: () => new Map(),
      wantedAt: () => [],
    }
    const on = { batches: 0, there: new Set([files[0]]) }
    roots.there = (root) => root === ROOT
    roots.mounted = () => false
    const removed = vi.fn(() => Promise.resolve())
    const created = vi.fn(() => Promise.resolve())
    const foreign = vi.fn(() => Promise.resolve())
    const watching = await watchFolders({
      engine: {
        removed,
        created,
        foreign,
        placed: (path: string) => ({ space, path: path.slice(ROOT.length + 1) }),
        entryAt: (path: string) => entries.get(path) ?? null,
        ownWork: () => false,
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
      },
      ready: () => ready.now,
      changed: () => (on.batches += 1),
    } as unknown as Watching)
    listing.answer = () =>
      Promise.resolve([...on.there].map((path) => ({ path, dir: false, size: 0, mtime: 0, id: null })))
    const hear = async (news: object) => {
      const before = on.batches
      watch.heard({ root: ROOT, changes: [], scan: false, gone: false, ...news })
      await vi.waitFor(() => expect(on.batches).toBeGreaterThan(before))
    }
    return { space, on, removed, created, foreign, watching, hear }
  }
  test('is read taking in what is there and removing nothing for what is not yet, then or at any later scan, and what comes later is its own', async () => {
    const { space, on, removed, created, foreign, watching, hear } = await cameBack({ now: true })
    await hear({ scan: true, back: true })
    expect(removed).not.toHaveBeenCalled()
    expect([...(space.unknown?.ids ?? [])].sort()).toEqual([files[1], files[2]].sort())
    on.there.add(files[1] ?? '')
    await hear({ scan: true })
    expect(removed, 'a whole scan of it in this run is one more look, not a verdict').not.toHaveBeenCalled()
    expect(foreign, 'a scan that finds it is its arrival').toHaveBeenCalledWith(files[1])
    expect([...(space.unknown?.ids ?? [])]).toEqual([files[2]])
    expect(created).not.toHaveBeenCalled()
    on.there.add(files[2] ?? '')
    await hear({
      changes: [
        { kind: 'renamed', from: `${ROOT}/.Old.md.tmp`, path: files[2], dir: false, size: 0, mtime: 0, id: null },
      ],
    })
    expect(foreign).toHaveBeenCalledWith(files[2])
    expect(created).not.toHaveBeenCalled()
    expect([...(space.unknown?.ids ?? [])]).toEqual([])
    watching.stop()
  })
  test('put behind until the space is caught up removes nothing when it is', async () => {
    const ready = { now: false }
    const { space, on, removed, watching, hear } = await cameBack(ready)
    await hear({ scan: true })
    await hear({ scan: true, back: true })
    expect(space.unknown?.all, 'until it is looked at, nothing in it is known').toBe(true)
    ready.now = true
    const before = on.batches
    watching.caughtUp('s')
    await vi.waitFor(() => expect(on.batches).toBeGreaterThan(before))
    expect(removed).not.toHaveBeenCalled()
    watching.stop()
  })
  test('back a second time in the run, nothing in it is known again until it is looked at', async () => {
    const ready = { now: true }
    const { space, on, watching, hear } = await cameBack(ready)
    for (const path of files) on.there.add(path)
    await hear({ scan: true, back: true })
    expect(space.unknown).toEqual({ all: false, ids: new Set() })
    ready.now = false
    await hear({ scan: true, back: true })
    expect(space.unknown?.all, 'a pass before its scan leaves it alone').toBe(true)
    watching.stop()
  })
  test('a look at it that fails leaves nothing in it known, and the next look that works settles it', async () => {
    const { space, on, removed, watching, hear } = await cameBack({ now: true })
    const listed = () => [...on.there].map((path) => ({ path, dir: false, size: 0, mtime: 0, id: null }))
    listing.answer = () => Promise.reject(new Error('would not list'))
    await hear({ scan: true, back: true })
    expect(space.unknown?.all).toBe(true)
    listing.answer = () => Promise.resolve(listed())
    await hear({ scan: true })
    expect(space.unknown?.all).toBe(false)
    expect(removed).not.toHaveBeenCalled()
    watching.stop()
  })
  test('a folder that comes after it leaves unknown, by its event or by a scan', async () => {
    const { space, watching, hear } = await cameBack({ now: true })
    for (const name of ['Trip', 'Box']) {
      space.entries.set(`${ROOT}/${name}`, {
        id: name,
        deleted: false,
        kind: 'folder',
        local_path: name,
        mtime: 0,
        size: 0,
      })
    }
    await hear({ scan: true, back: true })
    expect([...(space.unknown?.ids ?? [])]).toEqual(expect.arrayContaining(['Trip', 'Box']))
    await hear({ changes: [{ kind: 'created', path: `${ROOT}/Trip`, dir: true, size: 0, mtime: 0, id: null }] })
    expect(space.unknown?.ids.has('Trip'), 'its event').toBe(false)
    listing.answer = () => Promise.resolve([{ path: `${ROOT}/Box`, dir: true, size: 0, mtime: 0, id: null }])
    await hear({ scan: true })
    expect(space.unknown?.ids.has('Box'), 'a scan').toBe(false)
    watching.stop()
  })
  test('a look that was under way when it came back again leaves nothing in it known', async () => {
    const { space, foreign, watching } = await cameBack({ now: true })
    const asked: ((listed: unknown[]) => void)[] = []
    listing.answer = () => new Promise((answer) => asked.push(answer))
    const between: (boolean | undefined)[] = []
    foreign.mockImplementation(() => {
      between.push(space.unknown?.all)
      return Promise.resolve()
    })
    watch.heard({ root: ROOT, changes: [], scan: true, back: true, gone: false })
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    watch.heard({
      root: ROOT,
      changes: [{ kind: 'modified', path: files[0], dir: false, size: 1, mtime: 1, id: null }],
      scan: false,
      gone: false,
    })
    watch.heard({ root: ROOT, changes: [], scan: true, back: true, gone: false })
    asked[0]?.([{ path: files[0], dir: false, size: 0, mtime: 0, id: null }])
    await vi.waitFor(() => expect(between).toHaveLength(1))
    expect(between, 'a look from before it went again settles nothing').toEqual([true])
    await vi.waitFor(() => expect(asked).toHaveLength(2))
    asked[1]?.([{ path: files[0], dir: false, size: 0, mtime: 0, id: null }])
    await vi.waitFor(() => expect(space.unknown?.all).toBe(false))
    watching.stop()
  })
})
