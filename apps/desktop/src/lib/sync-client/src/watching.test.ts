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
const host: Pick<SyncHostPort, 'invoke'> = {
  invoke: <T>(command: string, args?: Record<string, unknown>) => {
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
describe('what is heard while a first pass runs', () => {
  const started = async () => {
    const created = vi.fn(() => Promise.resolve())
    const entries = new Map()
    const space = {
      id: 's',
      row: { root: ROOT },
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
            disk: { exists: () => Promise.resolve(true), read: () => Promise.resolve('words') },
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
            disk: { exists: () => Promise.resolve(true), read: () => Promise.resolve('words') },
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
              read: () => Promise.resolve('words'),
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
