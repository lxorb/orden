import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { ONE, rootIdentity } from '../../platform/src/api'
import { type Bare, RootDisk } from './root-disk'
import { kept, scanned as scan, type Watching } from './watching'
import { hearing as hearAll } from '../test/hearing'

const withDisks = (how: Watching): Watching => {
  const world = how.engine.core.world as unknown as Bare
  for (const space of how.engine.core.spaces.values())
    Object.assign(space, {
      drives: () => [],
      disk: new RootDisk({ ...world, drives: true, rootIdentity }, space),
    })
  const missed: Watching['engine']['missed'] = async (space, _known, unseen, unknown) => {
    if (unknown.length && unseen.length) throw new Error('not all was read')
    for (const { local_path } of unseen) {
      const path = `${space.row.root}/${local_path}`
      const absent = await space.disk.absent(path, ONE)
      if (absent) await how.engine.missing(path, absent)
    }
  }
  Object.assign(how.engine, {
    rooted: () => Promise.resolve(true),
    drive: () => Promise.resolve(true),
    lostOf: () => Promise.resolve(new Set()),
    missed,
  })
  return how
}
const placedIn =
  <Space>(space: Space) =>
  (path: string) =>
    path.startsWith(`${ROOT}/`) ? { space, path: path.slice(ROOT.length + 1) } : null
const hearing = (how: unknown) => hearAll(withDisks(how as Watching))
const scanned = (how: Watching, root: string) => scan(withDisks(how), root)

const listing = vi.hoisted(() => ({ answer: (): Promise<unknown[]> => Promise.resolve([]) }))
beforeEach(() => {
  listing.answer = () => Promise.resolve([])
})
const roots = vi.hoisted(() => ({
  id: (_root: string): string | null => 'disk',
}))
vi.mock('../../crate/src/api', () => ({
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
  placed: (path: string) => ({ path: path.slice(ROOT.length + 1) }),
  leavesOut: () => false,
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
      heldAt: () => null,
      paths: () => new Map(),
    }
    const how = {
      engine: {
        missing: removed,
        foreign: () => Promise.resolve(),
        settles: () => Promise.resolve(),
        placed: placedIn(space),
        ownWork: () => false,
        leavesOut: () => false,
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
  test('nothing is a delete while a folder would not list: what is missing may be in it', async () => {
    listing.answer = () =>
      Promise.resolve([{ path: `${ROOT}/shut`, dir: true, size: 0, mtime: 0, id: null, unlisted: true }])
    const removed = vi.fn(() => Promise.resolve())
    await expect(scanIt(false, removed)).rejects.toThrow('not all was read')
    expect(removed).not.toHaveBeenCalled()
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
    heldAt: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
    paths: () => new Map(),
  })
  const engineOf = (space: ReturnType<typeof spaceOf>, on: { there: Set<string> }) => ({
    missing: vi.fn((path: string) => {
      space.entries.delete(path)
      return Promise.resolve()
    }),
    foreign: vi.fn((_path: string, _dir?: boolean) => Promise.resolve()),
    settles: () => Promise.resolve(),
    placed: placedIn(space),
    heldAt: (path: string) => space.entries.get(path) ?? null,
    ownWork: () => false,
    leavesOut: () => false,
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
  test('hears all but an entry that could not be read, which is not made, and deletes nothing until it is', async () => {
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
    const look = scanned({ engine, ready: () => true } as unknown as Watching, ROOT)
    await expect(look).rejects.toThrow('not all was read')
    expect(engine.missing).not.toHaveBeenCalled()
    expect(engine.foreign.mock.calls.map(([path]) => path)).toEqual(
      ['n0', 'n1', 'New'].map((name) => `${ROOT}/${name}.md`),
    )
  })
})
describe('what is heard while a first pass runs', () => {
  const started = async (heldAt: () => unknown = () => null) => {
    const foreign = vi.fn((_path: string) => Promise.resolve())
    const entries = new Map()
    const space = {
      id: 's',
      row: { root: ROOT },
      rootId: 'disk',
      entries,
      key: (path: string) => path,
      heldAt: () => null,
      paths: () => new Map(),
    }
    let ready = false
    const { say, caughtUp, stop } = await hearing({
      engine: {
        foreign,
        settles: () => Promise.resolve(),
        placed: placedIn(space),
        heldAt,
        ownWork: () => false,
        leavesOut: () => false,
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
      ready: () => ready,
    })
    const passed = () => {
      ready = true
      caughtUp('s')
    }
    return { foreign, say, stop, passed }
  }
  const file = { path: `${ROOT}/late.md`, dir: false, size: 5, mtime: 1, id: null }
  test('is read once it is over, not at the next launch', async () => {
    const { foreign, say, stop, passed } = await started()
    await say({ changes: [{ kind: 'created', ...file }] })
    expect(foreign).not.toHaveBeenCalled()
    listing.answer = () => Promise.resolve([file])
    passed()
    await say()
    expect(foreign).toHaveBeenCalledWith(file.path, false, expect.objectContaining(file), false)
    stop()
  })
  test('a watch lost in the middle of it counts as well', async () => {
    const { foreign, say, stop, passed } = await started()
    await say({ scan: true })
    await say({ scan: true })
    listing.answer = () => Promise.resolve([file])
    passed()
    await say()
    expect(foreign).toHaveBeenCalledTimes(1)
    stop()
  })
  test('a look that failed is owed, and made again without news (lxorb/orden-issues#2992)', async () => {
    const { foreign, say, stop, passed } = await started()
    passed()
    listing.answer = () => {
      listing.answer = () => Promise.resolve([file])
      return Promise.reject(new Error('would not list'))
    }
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const heard = say({ scan: true })
      await vi.advanceTimersByTimeAsync(10_000)
      await heard
    } finally {
      vi.useRealTimers()
    }
    expect(foreign).toHaveBeenCalledWith(file.path, false, file, false)
    stop()
  })
  test('saves heard together are taken in side by side, and one that fails has the space looked at again', async () => {
    const { foreign, say, stop, passed } = await started(() => ({ id: 'n' }))
    passed()
    const saves = ['a', 'b', 'c'].map((name) => ({ ...file, kind: 'modified', path: `${ROOT}/${name}.md` }))
    let meet = (): void => undefined
    const met = new Promise<void>((done) => (meet = done))
    foreign.mockImplementation(async (path) => {
      if (foreign.mock.calls.length === saves.length) meet()
      await met
      if (path === saves[1]?.path) throw new Error('would not read')
    })
    const looked = vi.fn(() => Promise.resolve([]))
    listing.answer = looked
    await say({ changes: saves })
    expect(foreign.mock.calls.map(([path]) => path)).toEqual(saves.map((one) => one.path))
    expect(looked).toHaveBeenCalledTimes(1)
    stop()
  })
  test('nothing heard but the start of the watch: the pass read all of that', async () => {
    const { foreign, say, stop, passed } = await started()
    const asked = vi.fn(() => Promise.resolve([file]))
    listing.answer = asked
    passed()
    await say()
    expect(asked).not.toHaveBeenCalled()
    expect(foreign).not.toHaveBeenCalled()
    stop()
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
      heldAt: () => null,
      paths: () => new Map(),
    }
    const { say, stop } = await hearing({
      engine: {
        foreign: () => Promise.resolve(),
        settles: () => Promise.resolve(),
        placed: placedIn(space),
        heldAt: () => null,
        ownWork: () => false,
        leavesOut: () => false,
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
    })
    await say({ changes: [{ kind: 'renamed', from, path: to, dir: false, size: 1, mtime: 1, id: null }] })
    stop()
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
  const hear = async (changes: object[], there: string[]) => {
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
      heldAt: () => null,
      put: () => undefined,
      paths: () => new Map(),
    })
    const spaces = new Map([ROOT, OTHER].map((root) => [root, spaceAt(root)]))
    const { say, stop } = await hearing({
      engine: {
        missing: (path: string) => void done.push(`removed ${path}`),
        moved: (from: string, to: string) => void done.push(`moved ${from} ${to}`),
        foreign: (path: string) => void done.push(`heard ${path}`),
        settles: () => Promise.resolve(),
        placed: (path: string) => {
          const root = [ROOT, OTHER].find((one) => path.startsWith(`${one}/`))
          return root ? { space: spaces.get(root), path: path.slice(root.length + 1) } : null
        },
        heldAt: (path: string) => (there.includes(path) ? null : { id: path }),
        ownWork: () => false,
        leavesOut: () => false,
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
    })
    await say({ changes })
    stop()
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
    )
    expect(done).toEqual([
      `copied ${OTHER}/Diary.md ${ROOT}/Diary.md`,
      `removed ${OTHER}/Diary.md`,
      `heard ${ROOT}/Diary.md`,
    ])
  })
})
describe('a space whose folder is gone', () => {
  const files = ['Plan.md', 'Trip/Days.md'].map((rel) => `${ROOT}/${rel}`)
  const watched = async (goes: 'before its removals are read' | 'while its removals are read') => {
    const on = { root: true, files: new Set(files) }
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
      heldAt: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
      paths: () => new Map(),
    }
    const { say, stop } = await hearing({
      engine: {
        missing: removed,
        placed: placedIn(space),
        heldAt: (path: string) => entries.get(path) ?? null,
        ownWork: () => false,
        leavesOut: () => false,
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
    })
    const vanish = () => {
      on.files.clear()
      if (goes === 'before its removals are read') on.root = false
    }
    return { on, removed, say, stop, vanish }
  }
  const removals = files.map((path) => ({ kind: 'removed', path, dir: false, id: null }))
  test('deletes nothing in the account whether it goes before or while its removals are read, and a scan once it is back deletes as before', async () => {
    for (const goes of ['before its removals are read', 'while its removals are read'] as const) {
      const { on, removed, say, stop, vanish } = await watched(goes)
      vanish()
      await say({ changes: removals })
      expect(on.root, goes).toBe(false)
      listing.answer = () => Promise.resolve([])
      await say({ scan: true })
      expect(removed, goes).not.toHaveBeenCalled()
      on.root = true
      on.files.add(files[0] ?? '')
      listing.answer = () => Promise.resolve([{ path: files[0], dir: false, size: 0, mtime: 0, id: null }])
      await say({ scan: true })
      expect(removed.mock.calls, goes).toEqual([[files[1], known]])
      stop()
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
      heldAt: (path: string) => entries.get(`${ROOT}/${path}`) ?? null,
      paths: () => new Map(),
    }
    const on = { there: new Set([files[0]]) }
    roots.id = () => 'disk'
    const removed = vi.fn(() => Promise.resolve())
    const { say, caughtUp, stop } = await hearing({
      engine: {
        missing: removed,
        foreign: () => Promise.resolve(),
        settles: () => Promise.resolve(),
        placed: placedIn(space),
        heldAt: (path: string) => entries.get(path) ?? null,
        ownWork: () => false,
        leavesOut: () => false,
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
    })
    listing.answer = () =>
      Promise.resolve([...on.there].map((path) => ({ path, dir: false, size: 0, mtime: 0, id: null })))
    return { removed, say, caughtUp, stop }
  }
  test('the same folder, put behind until the space is caught up or not listed at first, has its deletes sent once it is listed', async () => {
    const ready = { now: false }
    const { removed, say, caughtUp, stop } = await cameBack(ready)
    await say({ scan: true })
    await say({ scan: true })
    expect(removed).not.toHaveBeenCalled()
    ready.now = true
    const { answer } = listing
    listing.answer = () => Promise.reject(new Error('would not list'))
    caughtUp('s')
    await say()
    expect(removed).not.toHaveBeenCalled()
    listing.answer = answer
    await say({ scan: true })
    expect(removed.mock.calls).toEqual([
      [files[1], known],
      [files[2], known],
    ])
    stop()
  })
})
