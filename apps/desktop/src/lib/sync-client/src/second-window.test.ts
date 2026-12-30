import 'fake-indexeddb/auto'
import '../../sync-ports'
import { needPort } from '@orden/contracts'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SpaceChange, SpaceNews } from '../../crate/src/api'
import { owed } from '../../held-database/src/api'
import { ONE, windows } from '../../platform/src/api'
import { forgiven, settled } from '../test/owes'
import { testWorld } from '../test/test-world'
import { locksOf } from '../test/window-pair'

vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  isNative: true,
}))
const disk = vi.hoisted(() => ({
  heard: (_news: SpaceNews): void => undefined,
  listed: (): Promise<unknown[]> => Promise.resolve([]),
}))
vi.mock('../../crate/src/api', () => ({
  scanSpace: () => disk.listed(),
  watchSpaces: (_roots: string[], heard: (news: SpaceNews) => void) => {
    disk.heard = heard
    return Promise.resolve()
  },
}))
interface Telling {
  left: (path: string) => Promise<boolean>
}
const opening = vi.hoisted(() => ({ store: (): unknown => null, world: (_telling: Telling): unknown => null }))
vi.mock('./store', () => ({
  openSyncStore: () => Promise.resolve(opening.store()),
}))
vi.mock('./app-world', () => ({ appWorld: (_: unknown, telling: Telling) => opening.world(telling) }))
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
  const outside = vi.spyOn(needPort('sync.workspace'), 'heardOutside')
  const end = [told('created', '/said')]
  for (const one of [changes, end]) disk.heard({ root: '/s', changes: one, scan: false, gone: false })
  await vi.waitFor(async () => {
    const { pending = [] } = await navigator.locks.query()
    if (pending.some(({ name }) => name?.startsWith('orden:changing:'))) return
    expect(outside).toHaveBeenCalledWith(expect.objectContaining({ changes: end }))
  })
  outside.mockRestore()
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
  await vi.waitFor(() => expect(engine.entryAt('/s/Goals.md')?.id).toBeDefined())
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
  const id = await vi.waitFor(() => {
    const made = runner.engine?.entryAt(day)?.id
    expect(made).toBeDefined()
    return made
  })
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
  await vi.waitFor(() => expect(runner.engine?.entryAt('/s/New')?.id).toBe(id))
  await files.typed('/s/After.md', 'heard after the look')
  await hears(told('created', '/s/After.md'))
  await vi.waitFor(() => expect(runner.engine?.entryAt('/s/After.md')?.id).toBeDefined())
  expect(runner.engine?.entryAt('/s/Old')).toBeNull()
})
test('the app does everything it does to a note through the window that syncs (lxorb/orden-issues#3327)', async () => {
  const { workspace } = await import('../../workspace/src/api')
  const held = vi.spyOn(runner, 'holder')
  const act = vi.fn(() => Promise.resolve())
  await workspace.fileOps.holding(() => '/elsewhere/a.md', act)
  expect(held).toHaveBeenCalledTimes(1)
  expect(act).toHaveBeenCalledWith('/elsewhere/a.md')
  held.mockRestore()
})
describe('what another window does at any moment', () => {
  type Runner = typeof runner
  type Engine = NonNullable<Runner['engine']>
  const acting = owed('sync-act')
  const file = { kind: 'file', root: '/s' } as const
  const removed = { op: 'removed', path: '/s/Plan.md', ...file } as const
  const moved = { op: 'moved', from: '/s/Plan.md', to: '/s/Goals.md', ...file } as const
  let other: Runner
  let locks: ReturnType<typeof locksOf>
  const echo = new BroadcastChannel('orden:windows')
  beforeAll(async () => {
    echo.onmessage = ({ data }: MessageEvent<object>) => {
      if (!('from' in data) || data.from === 'echo') return
      const to = 'to' in data && data.to === 'echo' ? { to: data.from } : {}
      echo.postMessage({ ...data, ...to, from: 'echo' })
    }
    await second.stop()
    await runner.stop()
  })
  afterAll(() => echo.close())
  beforeEach(() => {
    locks = locksOf()
    vi.stubGlobal('navigator', { locks: locks.manager })
    other = new (runner.constructor as new () => Runner)()
  })
  afterEach(async () => {
    await other.stop()
    await runner.stop()
    await forgiven('a')
  })
  const asks = ['exists', 'look', 'holds', 'folder', 'move', 'remove']
  const works = {
    'first look at the files': (engine: Engine) => {
      Object.assign(engine.core.spaces.get('s1') ?? {}, { rootId: null })
      return engine.pass('s1')
    },
    'rename from another device': (engine: Engine) => engine.renamed('/s/Plan.md', '/s/Later.md'),
  }
  async function leading(others: readonly string[]) {
    const files = new MemoryDisk()
    let step = (): Promise<void> => Promise.resolve()
    const watched = new Proxy(files, {
      get: (disk, name) => {
        const own = Reflect.get(disk, name, disk) as unknown
        if (typeof own !== 'function') return own
        const act = own.bind(disk) as (...args: unknown[]) => unknown
        if (!asks.includes(String(name))) return act
        return async (...args: unknown[]) => {
          await step()
          const said = await act(...args)
          await step()
          return said
        }
      },
    })
    const store = new MemoryStore('device-a')
    opening.store = () => store.open()
    opening.world = (telling) =>
      testWorld(watched, {
        drives: true,
        rootIdentity: () => Promise.resolve('disk'),
        left: telling.left,
      })
    account.user = { id: 'a', email: 'a@example.com' } as never
    await runner.start()
    const { engine } = runner
    if (!engine) throw new Error('the window did not take the engine')
    engine.core.addSpace('s1', '/s', 'owner')
    engine.core.firstDone('s1')
    const space = engine.core.spaces.get('s1')
    if (!space) throw new Error('no space')
    Object.assign(space, { rootId: 'disk' })
    await engine.core.commit()
    const made = async (path: string) => {
      await files.typed(path, `words of ${path}`)
      return (await engine.created(path, false, `words of ${path}`)) ?? ''
    }
    for (const path of others) await made(path)
    const id = await made('/s/Plan.md')
    void other.start()
    const during = async (work: (engine: Engine) => Promise<unknown>, each: (at: number) => Promise<void>) => {
      let at = 0
      step = () => each(at++)
      await work(engine).catch(() => undefined)
      step = () => Promise.resolve()
      return at
    }
    const lies = () => space.entries.get(id)?.local_path
    return { engine, files, id, during, lies }
  }
  async function seen(engine: Engine, id: string) {
    const row = engine.core.spaces.get('s1')?.entries.get(id) ?? {}
    Object.assign(row, { seq: 1 })
    await vi.waitFor(() => {
      windows.say('sync-hello', { account: 'a' })
      expect(other.tracked('/s/Plan.md')?.id).toBe(id)
    })
    Object.assign(row, { seq: null })
  }
  const acts = {
    removed: {
      op: removed,
      run: (files: InstanceType<typeof MemoryDisk>) => files.remove('/s/Plan.md'),
    },
    moved: {
      op: moved,
      run: (files: InstanceType<typeof MemoryDisk>) => files.move('/s/Plan.md', '/s/Goals.md'),
    },
  }
  const cases = Object.entries(acts).flatMap(([name, act]) =>
    Object.entries(works).flatMap(([during, work]) =>
      ['ends well', 'is cut off once the file went'].flatMap((how) =>
        [[], ['/s/Other.md']].map((others) => ({ name, act, during, work, how, others })),
      ),
    ),
  )
  test.each(cases)(
    'a note $name in another window at any step of a $during, by an act that $how, stays so, beside $others (lxorb/orden-issues#3179)',
    async ({ name, act: { op, run }, work, how, others }) => {
      for (let at = 0, steps = 1; at <= steps; at += 1) {
        const { engine, files, id, during, lies } = await leading(others)
        let over = (): void => undefined
        const worked = new Promise<void>((done) => (over = done))
        let acting: Promise<void> = Promise.resolve()
        const act = () =>
          new Promise<void>((went) => {
            const doing = async () => {
              await run(files).finally(went)
              await worked
              if (how !== 'ends well') throw new Error('cut off')
            }
            acting = other.doer(op, doing).catch(() => undefined)
          })
        steps = await during(work, (now) => (now === at ? act() : Promise.resolve()))
        if (at >= steps) await act()
        over()
        await acting
        await settled('a')
        const paths = [...files.files.keys()].filter((path) => path !== '/s/Other.md')
        await vi.waitFor(() => {
          expect({ at, live: engine.isLive(id), lies: lies(), paths }).toEqual({
            at,
            live: name === 'moved' || paths.length > 0,
            lies: paths[0]?.slice('/s/'.length) ?? '',
            paths: name === 'moved' || paths.length > 0 ? [expect.any(String)] : [],
          })
        })
        await other.stop()
        await runner.stop()
        other = new (runner.constructor as new () => Runner)()
      }
    },
  )
  test.each(['a rename', 'a deletion'])(
    '%s in another window, at any step of a rename from another device, is done to the note where it now is (lxorb/orden-issues#3327)',
    async (what) => {
      locks.busy('orden:window:echo')
      const followed = vi.spyOn(needPort('sync.workspace'), 'fileMoved')
      for (let at = 0, steps = 1; at <= steps; at += 1) {
        const { files, id, during, engine, lies } = await leading([])
        await seen(engine, id)
        const act = () =>
          other.holder([() => '/s/Plan.md'], ([from]) => {
            if (!from) throw new Error('the note is gone')
            expect(other.tracked(from)?.id).toBe(id)
            if (from !== '/s/Plan.md') expect(followed).toHaveBeenCalledWith('/s/Plan.md', from, 'file')
            return what === 'a rename'
              ? other.doer({ ...moved, from, to: '/s/Mine.md' }, () => files.move(from, '/s/Mine.md'))
              : other.doer({ ...removed, path: from }, () => files.remove(from))
          })
        let acting: Promise<void> | undefined
        steps = await during(works['rename from another device'], (now) => {
          if (now === at) acting = act()
          return Promise.resolve()
        })
        if (at >= steps) acting = act()
        await expect(acting).resolves.toBeUndefined()
        await settled('a')
        await vi.waitFor(() =>
          expect({ at, live: engine.isLive(id), lies: lies(), paths: [...files.files.keys()] }).toEqual(
            what === 'a rename'
              ? { at, live: true, lies: 'Mine.md', paths: ['/s/Mine.md'] }
              : { at, live: false, lies: '', paths: [] },
          ),
        )
        await other.stop()
        await runner.stop()
        other = new (runner.constructor as new () => Runner)()
      }
    },
  )
  test('another window knows a note by its new place at once, and one whose text is not on this device', async () => {
    locks.busy('orden:window:echo')
    const { engine, id } = await leading([])
    await seen(engine, id)
    other.follows({ ...moved, to: '/s/New/Goals.md' })
    expect(other.tracked('/s/Plan.md')).toBeNull()
    expect([other.tracked('/s/New/Goals.md')?.id, other.idsIn('/s/New')]).toEqual([id, [id]])
    const space = engine.core.spaces.get('s1')
    const row = space?.entries.get(id)
    if (!space || !row) throw new Error('no note')
    Object.assign(row, { seq: 1, local_path: '' })
    const few = vi.spyOn(space, 'keepsFew', 'get').mockReturnValue(true)
    await vi.waitFor(() => {
      windows.say('sync-hello', { account: 'a' })
      expect(other.tracked('/s/Plan.md')?.id).toBe(id)
    })
    expect([other.idsIn('/s'), other.fileOf(id)]).toEqual([[id], null])
    few.mockRestore()
    Object.assign(row, { seq: null, local_path: 'Plan.md' })
  })
  test('a window that moves a note itself knows it by its new place before the step is carried out', async () => {
    locks.busy('orden:window:echo')
    const { engine, id } = await leading([])
    await seen(engine, id)
    const followed = other.follow(moved)
    expect([other.tracked('/s/Plan.md'), other.tracked('/s/Goals.md')?.id]).toEqual([null, id])
    await followed
  })
  test('sync leaves a note where it is for as long as another window acts on it, and no longer (lxorb/orden-issues#3327)', async () => {
    locks.busy('orden:window:echo')
    const { engine, files, id, lies } = await leading([])
    await seen(engine, id)
    await other.holder([() => '/s/Plan.md'], async ([at]) => {
      await engine.renamed('/s/Plan.md', '/s/Later.md')
      expect([at, lies(), [...files.files.keys()]]).toEqual(['/s/Plan.md', 'Plan.md', ['/s/Plan.md']])
    })
    await vi.waitFor(() => expect([lies(), [...files.files.keys()]]).toEqual(['Later.md', ['/s/Later.md']]))
  })
  test('several notes another window acts on at once are all left where they are, for one turn of that window (lxorb/orden-issues#3374)', async () => {
    locks.busy('orden:window:echo')
    const { engine, files, id, lies } = await leading(['/s/Other.md'])
    await seen(engine, id)
    const lying = () => [...files.files.keys()].sort()
    const paths = ['/s/Plan.md', '/s/Other.md']
    await other.holder(
      [...paths, null].map((path) => () => path),
      async (ats) => {
        await engine.renamed('/s/Plan.md', '/s/Later.md')
        await engine.renamed('/s/Other.md', '/s/Another.md')
        expect([ats, lies(), lying()]).toEqual([[...paths, null], 'Plan.md', [...paths].sort()])
        const { held = [], pending = [] } = await navigator.locks.query()
        const turns = [held, pending].map((all) => all.filter(({ name }) => name?.startsWith('orden:changing:a:')))
        expect(turns.map((all) => all.length)).toEqual([1, 1])
      },
    )
    await vi.waitFor(() => expect(lying()).toEqual(['/s/Another.md', '/s/Later.md']))
  })
  test.each(['removed', 'moved'] as const)('a note not %s after all stays as it is', async (name) => {
    const { engine, id, lies } = await leading([])
    await expect(other.doer(acts[name].op, () => Promise.reject(new Error('refused')))).rejects.toThrow('refused')
    await vi.waitFor(async () => expect(await acting.of('a')).toEqual([]))
    await settled('a')
    expect([engine.isLive(id), lies()]).toEqual([true, 'Plan.md'])
  })
  test('an act whose holder does not answer asks again for the note where it is by then, and is told as not done when nobody answers (lxorb/orden-issues#3327)', async () => {
    locks.busy('orden:window:echo')
    const { engine, id } = await leading([])
    await seen(engine, id)
    let now = '/s/Plan.md'
    const done: (string | null)[] = []
    const act = () => other.holder([() => now], (ats) => Promise.resolve(void done.push(...ats)))
    const holds = vi.spyOn(engine, 'holding')
    holds.mockImplementationOnce(() => {
      now = '/s/Goals.md'
      return Promise.reject(new Error('busy'))
    })
    await act()
    expect(done).toEqual(['/s/Goals.md'])
    holds.mockClear()
    holds.mockRejectedValue(new Error('busy'))
    await expect(act()).rejects.toThrow()
    expect(holds).toHaveBeenCalledTimes(3)
    expect(done).toEqual(['/s/Goals.md'])
    holds.mockRestore()
  })
  test('an act still going on waits for its end, whatever else is told meanwhile', async () => {
    const { engine, files, id, during, lies } = await leading([])
    const doing = async () => {
      await other.wrote('/s/Plan.md')
      await settled('a')
      await files.remove('/s/Plan.md')
      await other.wrote('/s/Plan.md')
      await settled('a')
      await during(works['first look at the files'], () => Promise.resolve())
      expect(engine.isLive(id)).toBe(true)
      return 'trash-1'
    }
    await other.doer(removed, doing)
    await vi.waitFor(() => expect([engine.isLive(id), lies()]).toEqual([false, '']))
    await files.typed('/s/Plan.md', 'words of /s/Plan.md')
    await other.follow({ op: 'created', path: '/s/Plan.md', back: 'trash-1', ...file })
    await vi.waitFor(() => expect([engine.isLive(id), lies()]).toEqual([true, 'Plan.md']))
  })
  test('a rename whose window ended and the rename that came after it are taken in the order they were made', async () => {
    const { engine, files, id, lies } = await leading([])
    await files.move('/s/Plan.md', '/s/Goals.md')
    await acting.owe('a', 'ended', { kind: 'op', op: moved, entry: id })
    await files.move('/s/Goals.md', '/s/Later.md')
    await other.follow({ op: 'moved', from: '/s/Goals.md', to: '/s/Later.md', ...file })
    await settled('a')
    await vi.waitFor(() => expect([lies(), engine.heldAt('/s/Later.md')?.id]).toEqual(['Later.md', id]))
  })
  test('a file another window took away is not among the lost until that window told of it', async () => {
    const { engine, files, id } = await leading([])
    const space = engine.core.spaces.get('s1')
    const entry = space?.entries.get(id)
    if (!space || !entry) throw new Error('no note')
    await other.doer(removed, async () => {
      await files.remove('/s/Plan.md')
      expect([...(await engine.lostOf(space, [entry]))]).toEqual([])
      expect(await space.disk.absent('/s/Plan.md', ONE)).toBeNull()
    })
    await vi.waitFor(() => expect(engine.isLive(id)).toBe(false))
  })
  test('a deletion by a window that then died is taken in by the next pass, and no name is refused meanwhile', async () => {
    const { engine, files } = await leading([])
    await files.mkdir('/s/Box')
    await engine.created('/s/Box', true)
    await files.typed('/s/Box/In.md', 'inside')
    const id = (await engine.created('/s/Box/In.md', false, 'inside')) ?? ''
    const doc = await engine.core.use(() => engine.core.doc(id))
    if (!doc) throw new Error('no words')
    await engine.holdFile(doc, 'inside', 'inside, mine')
    const op = { op: 'removed', path: '/s/Box', kind: 'folder', root: '/s' }
    await acting.owe('a', 'ended', { kind: 'op', op })
    await files.remove('/s/Box/In.md')
    await files.rmdir('/s/Box')
    expect(await engine.held.answer(id, 'both')).toBe('/s/Box/In (here).md')
    expect(await acting.of('a')).toHaveLength(1)
    runner.kick('everywhere')
    await vi.waitFor(async () => expect(await acting.of('a')).toEqual([]))
  })
})
