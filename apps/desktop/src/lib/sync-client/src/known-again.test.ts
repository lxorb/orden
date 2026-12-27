import '../../sync-ports'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { type Listed, type SpaceChange, type SpaceNews, WELCOME } from '@orden/contracts'
import { leftRecord } from '../../sync-left/src/api'
import { firstPass, freshDevice, type LeftKnown, restarted, rootKey, saidIn } from '../test/sim-device'

const at = vi.hoisted(() => ({ list: (): unknown[] => [] }))
vi.mock('../../crate/src/api', () => ({
  landedElsewhere: () => new Map(),
  scanSpace: () => Promise.resolve(at.list()),
}))
const { watchFolders } = await import('./api')
const { recordLeft } = await leftRecord()
const [PLAN, TRIP] = ['Plan.md', 'Trip.md']
const words = (name: string) => `words of ${name}\n`
type Files = Record<string, string>
const STOOD: Files = { [PLAN]: words(PLAN), [TRIP]: words(TRIP) }

async function world(stood = STOOD) {
  const account = new ReferenceAccount(new Clock(), [])
  const other = await freshDevice(account, 'other', stood)
  expect(await firstPass(other.engine.core, other.space(), null)).toBe(true)
  for (let round = 0; round < 3; round += 1) await other.engine.pass('sim')
  const ids = Object.fromEntries(
    [...other.space().entries.values()].flatMap((one) => (one.kind === 'folder' ? [] : [[one.local_path, one.id]])),
  )
  const here = await freshDevice(account, 'here')
  const { root } = here.space().row
  Object.assign(here.world, { drives: true, said: saidIn(account) })
  let { engine } = here
  const put = async (files: Files) => {
    for (const path of [...here.disk.files.keys()]) await here.disk.remove(path)
    for (const path of [...here.disk.folders]) if (path !== root) here.disk.folders.delete(path)
    for (const [name, text] of Object.entries(files)) await here.disk.typed(`${root}/${name}`, text)
  }
  const pass = async () => {
    for (let round = 0; round < 3; round += 1) await engine.pass('sim')
  }
  const leftBy0234 = async (): Promise<LeftKnown | null> => {
    const notes = Object.fromEntries(
      await Promise.all(
        Object.entries(stood).map(async ([path, text]) => [
          path,
          { id: ids[path], version: 0, hash: await here.world.digest(text) },
        ]),
      ),
    )
    const mirror = { spaceId: 'sim', root, cursor: 0, notes, offered: {}, files: {}, dropped: false, shared: false }
    const saved: unknown = JSON.parse(JSON.stringify({ account: 'u1', seen: true, mirrors: { [root]: mirror } }))
    return recordLeft(saved)?.spaces[root] ?? null
  }
  const scan = async () => {
    const listed = (paths: Iterable<string>, dir: boolean) =>
      [...paths].flatMap((path) =>
        path === root ? [] : [{ path, dir, size: here.disk.files.get(path)?.length ?? 0, mtime: 1, id: null }],
      )
    at.list = () => [...listed(here.disk.folders, true), ...listed(here.disk.files.keys(), false)]
    const hear = () => Promise.resolve(() => undefined)
    let changed = (): void => undefined
    const looked = new Promise<boolean>((resolve) => {
      changed = () => {
        resolve(true)
      }
    })
    const watched = await watchFolders({ engine, ready: () => true, changed, hear, tell: () => undefined })
    await looked
    watched.stop()
  }
  return {
    put,
    pass,
    scan,
    ids,
    key: (path: string) => here.space().key(path),
    signedIn: async (known: Partial<LeftKnown> = {}, carried?: ReadonlyMap<string, string>) => {
      const left = await leftBy0234()
      expect(left).not.toHaveProperty('rootId')
      return firstPass(engine.core, here.space(), left && { ...left, ...known }, carried)
    },
    updated: async (files: Files) => {
      await put(stood)
      expect(await firstPass(engine.core, here.space(), null)).toBe(true)
      await pass()
      engine.core.owe('meta', rootKey('sim'))
      await engine.core.commit()
      engine.stop()
      await put(files)
      engine = await restarted(here, engine)
      const passed = await engine.pass('sim')
      await scan()
      return passed
    },
    digest: (text: string) => here.world.digest(text),
    files: () => Object.fromEntries([...here.disk.files].map(([path, text]) => [path.slice(root.length + 1), text])),
    sent: async () => {
      const { entries, texts } = await account.view()
      return Object.fromEntries(entries.map((one) => [one.name, texts[one.id]]))
    },
    live: async () => (await account.view()).entries.map((one) => one.id),
  }
}
const NOW = { 'Now.md': words(PLAN), 'Later.md': words(TRIP) }
const CASES: [string, Files, Files][] = [
  [
    'one is renamed',
    { [PLAN]: words(PLAN), 'Later.md': words(TRIP) },
    { [PLAN]: words(PLAN), 'Later.md': words(TRIP) },
  ],
  ['all are renamed', NOW, NOW],
  [
    'all are renamed and one is edited',
    { 'Now.md': words(PLAN), 'Later.md': 'edited\n' },
    { 'Now.md': words(PLAN), 'Later.md': 'edited\n', [TRIP]: words(TRIP) },
  ],
  ['none is left', {}, STOOD],
]
describe('a folder whose id no released version wrote down is known again when of its notes', () => {
  test.each(CASES)('%s, after a sign-out', async (_, disk, after) => {
    const { put, pass, signedIn, files, sent } = await world()
    await put(disk)
    expect(await signedIn()).toBe(true)
    await pass()
    expect(await sent()).toEqual(after)
    expect(files()).toEqual(after)
  })
  test.each(CASES)('%s, while signed in', async (_, disk, after) => {
    const { pass, updated, files, sent } = await world()
    expect(await updated(disk)).toMatchObject({ stranger: false })
    await pass()
    expect(await sent()).toEqual(after)
    expect(files()).toEqual(after)
  })
})
describe('and is a stranger, of which nothing is sent and to which nothing is written, when', () => {
  test.each<[string, Files, Files]>([
    ['every note in it has another name and other words', { 'Now.md': 'new\n' }, STOOD],
    ['only an empty note stands for an empty one', { 'Now.md': ' \n' }, { [PLAN]: ' \n' }],
    ['only the words Orden itself wrote are the same', { 'Now.md': WELCOME }, { [PLAN]: WELCOME }],
  ])('%s', async (_, disk, stood) => {
    const left = await world(stood)
    await left.put(disk)
    expect(await left.signedIn()).toBe('stranger')
    expect([left.files(), await left.sent()]).toEqual([disk, stood])
    const updated = await world(stood)
    expect(await updated.updated(disk)).toMatchObject({ stranger: true })
    await updated.pass()
    expect([updated.files(), await updated.sent()]).toEqual([disk, stood])
  })
  test('the same words are in another space too', async () => {
    const { put, signedIn, files, digest } = await world()
    await put(NOW)
    const elsewhere = new Set(await Promise.all(Object.values(NOW).map(digest)))
    expect(await signedIn({ elsewhere })).toBe('stranger')
    expect(files()).toEqual(NOW)
  })
})
test('a note renamed and edited in the app while signed out is known by the id it carried', async () => {
  const { put, key, signedIn, ids } = await world({ [PLAN]: words(PLAN) })
  await put({ 'Now.md': 'edited\n' })
  expect(await signedIn({}, new Map([[key('Now.md'), ids[PLAN] ?? '']]))).toBe(true)
})
test('whatever became of the notes, taking the folder up deletes none on the account and loses no word', async () => {
  const PATHS = [PLAN, 'A/One.md', 'A/Two.md', 'A/Three.md']
  const elsewhere = (path: string) => (path === PLAN ? 'Now.md' : path.replace('A/', 'B/'))
  const FATES: ((path: string) => Files)[] = [
    (path) => ({ [path]: words(path) }),
    () => ({}),
    (path) => ({ [elsewhere(path)]: words(path) }),
    (path) => ({ [path]: `edited ${words(path)}` }),
    (path) => ({ [elsewhere(path)]: `edited ${words(path)}` }),
  ]
  const stood = Object.fromEntries(PATHS.map((path) => [path, words(path)]))
  const fates = PATHS.reduce<Files[]>(
    (all, path) => all.flatMap((files) => FATES.map((fate) => ({ ...files, ...fate(path) }))),
    [{}],
  )
  expect(fates).toHaveLength(FATES.length ** PATHS.length)
  for (const disk of fates) {
    for (const update of [true, false]) {
      const one = await world(stood)
      if (!update) await one.put(disk)
      const taken = update ? !(await one.updated(disk))?.stranger : (await one.signedIn()) === true
      for (let round = 0; round < 2; round += 1) {
        await one.pass()
        if (taken) await one.scan()
      }
      const said = JSON.stringify([update, disk])
      expect(await one.live(), said).toEqual(expect.arrayContaining(Object.values(one.ids)))
      const kept = taken
        ? [...Object.values(await one.sent()), ...Object.values(one.files())]
        : Object.values(one.files())
      expect(kept, said).toEqual(expect.arrayContaining(Object.values(disk)))
      if (!taken) expect(one.files(), said).toEqual(disk)
    }
  }
}, 120_000)
type Watched = Awaited<ReturnType<typeof watchFolders>>
const wordsOf = (name: string) => `words of ${name}\n`
const [A, B, C] = ['A.md', 'B.md', 'C.md']
const THREE: Files = { [A]: wordsOf('A'), [B]: wordsOf('B'), [C]: wordsOf('C') }
const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})
async function outsideWorld(stood = THREE) {
  const account = new ReferenceAccount(new Clock(), [])
  const here = await freshDevice(account, 'here', stood)
  const { disk } = here
  const { root } = here.space().row
  let { engine } = here
  const space = () => engine.core.spaces.get('sim') ?? here.space()
  const numbers = disk.ids
  let made = 0
  const under = (path: string, top: string) => path === top || path.startsWith(`${top}/`)
  const full = (name: string) => `${root}/${name}`
  const listed = (path: string): Listed => ({
    path,
    dir: false,
    size: disk.files.get(path)?.length ?? 0,
    mtime: disk.times.get(path) ?? 0,
    id: String(numbers.get(path)),
  })
  const dirs = new Map<string, string>()
  const folder = (path: string): Listed => {
    if (!dirs.has(path)) dirs.set(path, `folder ${String((made += 1))}`)
    return { path, dir: true, size: 0, mtime: 1, id: dirs.get(path) ?? null }
  }
  at.list = () => [
    ...[...disk.folders].flatMap((path) => (path === root ? [] : [folder(path)])),
    ...[...disk.files.keys()].map(listed),
  ]
  const tabs = new Map<string, string>()
  const told: { from: string; held: boolean }[] = []
  let held = false
  let hear: (news: SpaceNews) => void = () => undefined
  let watched: Watched | null = null
  const settled = () => vi.waitFor(() => expect(over).toBe(true))
  let over = true
  const moved = (from: string, to: string) => {
    for (const [tab, path] of tabs) if (under(path, from)) tabs.set(tab, to + path.slice(from.length))
  }
  const open = async () => {
    over = false
    watched = await watchFolders({
      engine,
      ready: () => true,
      changed: () => undefined,
      hear: (heard) => {
        hear = heard
        return Promise.resolve(() => undefined)
      },
      tell: (news) => {
        for (const one of news.changes) if (one.kind === 'renamed') moved(one.from, one.path)
        over ||= news.scan || news.changes.some((one) => one.path === full('.over'))
      },
      moved: (from, to) => {
        told.push({ from, held })
        moved(from, to)
        return Promise.resolve()
      },
      gone: (path) => {
        for (const [tab, at] of tabs) if (at === path) tabs.delete(tab)
        return Promise.resolve()
      },
      holding: async (_path, run) => {
        held = true
        await run().finally(() => (held = false))
      },
    })
    stops.push(() => watched?.stop())
    await settled()
  }
  expect(await firstPass(engine.core, space(), null)).toBe(true)
  for (let round = 0; round < 3; round += 1) await engine.pass('sim')
  await open()
  const ids = Object.fromEntries([...space().entries.values()].map((one) => [one.local_path, one.id]))
  for (const name of Object.keys(ids)) tabs.set(name, full(name))
  const move = disk.move.bind(disk)
  const mv = async (from: string, to: string) => {
    await move(full(from), full(to))
    for (const [path, id] of [...dirs]) {
      if (!under(path, full(from))) continue
      dirs.delete(path)
      dirs.set(full(to) + path.slice(full(from).length), id)
    }
  }
  const outside = {
    mv,
    rm: (name: string) => disk.remove(full(name)),
    rmdir: (name: string) => disk.rmdir(full(name)),
    type: (name: string, text: string) => disk.typed(full(name), text),
    saved: async (name: string, text: string) => {
      await disk.remove(full(name))
      await disk.typed(full(name), text)
    },
    swap: async (one: string, other: string) => {
      await mv(one, 'aside')
      await mv(other, one)
      await mv('aside', other)
    },
  }
  type Outside = typeof outside
  let news: SpaceChange[] = []
  const says = (was: ReadonlyMap<string, Listed>, now: ReadonlyMap<string, Listed>): SpaceChange[] => {
    const known = new Map(was)
    const said: SpaceChange[] = []
    const deep = ({ path }: Listed) => path.split('/').length
    const there = [...now.values()].sort((a, b) => deep(a) - deep(b) || (a.path < b.path ? -1 : 1))
    const arrives = (one: Listed) => {
      const above = one.path.slice(0, one.path.lastIndexOf('/'))
      if (known.has(one.path) || (above !== root && known.get(above)?.id !== now.get(above)?.id)) return false
      const left = ([path, had]: [string, Listed]) =>
        had.id === one.id && now.get(path)?.id !== one.id && !under(one.path, path)
      const from = [...known].find(left)?.[0]
      for (const [path, had] of from === undefined ? [] : [...known]) {
        if (!under(path, from!)) continue
        known.delete(path)
        known.set(one.path + path.slice(from!.length), had)
      }
      if (from === undefined) known.set(one.path, one)
      said.push(from === undefined ? { ...one, kind: 'created' } : { ...one, kind: 'renamed', from })
      return true
    }
    const another = () => {
      const [first, ...rest] = there.filter(
        (one) => one.dir && known.has(one.path) && known.get(one.path)?.id !== one.id,
      )
      for (const one of first ? [first, ...rest.filter((two) => deep(two) === deep(first))] : [])
        known.set(one.path, one)
      return first !== undefined
    }
    const leaves = (path: string) => {
      const had = known.get(path)
      if (!had || now.has(path)) return false
      for (const at of [...known.keys()]) if (under(at, path)) known.delete(at)
      said.push({ kind: 'removed', path, dir: had.dir, id: had.id })
      return true
    }
    const spelled = new Map(there.map((one) => [one.path.toLowerCase(), one.id]))
    const respelled = (path: string) => (spelled.get(path.toLowerCase()) ?? known.get(path)?.id) !== known.get(path)?.id
    for (const path of [...known.keys()].sort()) if (respelled(path)) leaves(path)
    while (there.filter(arrives).length || another() || [...known.keys()].sort().filter(leaves).length);
    for (const one of there) {
      const had = known.get(one.path)
      if (!one.dir && had && (had.id !== one.id || had.mtime !== one.mtime)) said.push({ ...one, kind: 'modified' })
    }
    return said
  }
  const stands = () => new Map((at.list() as Listed[]).map((one) => [one.path, one]))
  return {
    ids,
    space,
    disk,
    outside,
    engine: () => engine,
    run: async (how: 'open' | 'closed', act: (disk: Outside) => Promise<unknown>) => {
      const was = stands()
      if (how === 'closed') {
        watched?.stop()
        engine.stop()
        await act(outside)
        engine = await restarted(here, engine)
        await open()
      } else {
        await act(outside)
        over = false
        news = says(was, stands())
        const changes = [...news, { kind: 'removed' as const, path: full('.over'), dir: false, id: null }]
        hear({ root, changes, scan: false, gone: false })
        await settled()
      }
      for (let round = 0; round < 3; round += 1) await engine.pass('sim')
    },
    shows: async () => {
      const { entries, texts } = await account.view()
      const name = Object.fromEntries(Object.entries(ids).map(([path, id]) => [id, path]))
      return Object.fromEntries(entries.map(({ id, name: is }) => [name[id] ?? 'new', [is, texts[id]]]))
    },
    account,
    told,
    news: () =>
      news.map((one) => {
        const [from, to] = [one.kind === 'renamed' ? one.from : one.path, one.path].map((path) =>
          path.slice(root.length + 1),
        )
        return from === to ? `${one.kind} ${String(to)}` : `${one.kind} ${String(from)} ${String(to)}`
      }),
    tabs: () => Object.fromEntries([...tabs].map(([tab, path]) => [tab, path.slice(root.length + 1)])),
    onDisk: () => Object.fromEntries([...disk.files].map(([path, text]) => [path.slice(root.length + 1), text])),
  }
}
type OutsideWorld = Awaited<ReturnType<typeof outsideWorld>>
type Case = [string, (disk: OutsideWorld['outside']) => Promise<unknown>, Record<string, [string, string]>]
const is = (name: string): [string, string] => [`${name}.md`, wordsOf(name)]
const RENAMES: Case[] = [
  ['two swapped', (disk) => disk.swap(A, B), { [A]: [B, wordsOf('A')], [B]: [A, wordsOf('B')], [C]: is('C') }],
  [
    'three turned round',
    async (disk) => {
      await disk.swap(A, B)
      await disk.swap(A, C)
    },
    { [A]: [B, wordsOf('A')], [B]: [C, wordsOf('B')], [C]: [A, wordsOf('C')] },
  ],
  [
    'one renamed and another given its name',
    async (disk) => {
      await disk.mv(A, 'D.md')
      await disk.mv(C, A)
    },
    { [A]: ['D.md', wordsOf('A')], [B]: is('B'), [C]: [A, wordsOf('C')] },
  ],
  [
    'one renamed and its old name used again',
    async (disk) => {
      await disk.mv(A, 'D.md')
      await disk.type(A, 'another note\n')
    },
    { [A]: ['D.md', wordsOf('A')], [B]: is('B'), [C]: is('C'), new: [A, 'another note\n'] },
  ],
  [
    'one put over another',
    async (disk) => {
      await disk.rm(A)
      await disk.mv(C, A)
    },
    { [B]: is('B'), [C]: [A, wordsOf('C')] },
  ],
  [
    'one copied over another',
    (disk) => disk.type(A, wordsOf('B')),
    { [A]: [A, wordsOf('B')], [B]: is('B'), [C]: is('C') },
  ],
  [
    'one saved as a new file',
    (disk) => disk.saved(A, 'A edited\n'),
    { [A]: [A, 'A edited\n'], [B]: is('B'), [C]: is('C') },
  ],
]
describe.each(['open', 'closed'] as const)(
  'files renamed outside Orden while it is %s (lxorb/orden-issues#3015)',
  (how) => {
    test.each(RENAMES)('%s: a public link stays with the note it was made for', async (_, act, after) => {
      const { run, shows, onDisk, tabs } = await outsideWorld()
      await run(how, act)
      expect(await shows()).toEqual(after)
      expect(onDisk()).toEqual(Object.fromEntries(Object.values(after)))
      const named = Object.fromEntries(
        Object.entries(after).flatMap(([was, [now]]) => (was === 'new' ? [] : [[was, now]])),
      )
      expect(tabs()).toMatchObject(named)
    })
  },
)

describe('words that show which note a file is (lxorb/orden-issues#3015)', () => {
  const stay = { [A]: is('A'), [B]: is('B'), [C]: is('C') }
  test.each(['open', 'closed'] as const)(
    'notes of one name in two folders keep it, swapped while it is %s',
    async (how) => {
      const [t, r] = ['T/A.md', 'R/A.md']
      const { run, onDisk, space, ids } = await outsideWorld({ [t]: wordsOf('T'), [r]: wordsOf('R') })
      await run(how, (disk) => disk.swap(t, r))
      expect(onDisk()).toEqual({ [t]: wordsOf('R'), [r]: wordsOf('T') })
      expect([space().heldAt(r)?.id, space().heldAt(t)?.id]).toEqual([ids[t], ids[r]])
      expect([...space().entries.values()].map((one) => one.name).sort()).toEqual(['A.md', 'A.md', 'R', 'T'])
    },
  )
  test.each(['open', 'closed'] as const)(
    'a folder is moved before the files in it change places, while it is %s',
    async (how) => {
      const { run, onDisk, space, ids } = await outsideWorld({
        [A]: wordsOf('A'),
        'T/A.md': wordsOf('T'),
        'T/B.md': wordsOf('B'),
      })
      await run(how, async (disk) => {
        await disk.mv('T', 'S')
        await disk.swap(A, 'S/A.md')
      })
      expect(onDisk()).toEqual({ [A]: wordsOf('T'), 'S/A.md': wordsOf('A'), 'S/B.md': wordsOf('B') })
      const now = ['S/A.md', A, 'S/B.md'].map((path) => space().heldAt(path)?.id)
      expect(now).toEqual([A, 'T/A.md', 'T/B.md'].map((path) => ids[path]))
    },
  )
  test.each(['open', 'closed'] as const)('the longest names there can be are swapped, while it is %s', async (how) => {
    const [x, y] = ['x', 'y'].map((one) => `${one.repeat(252)}.md`) as [string, string]
    const { run, shows } = await outsideWorld({ [x]: wordsOf('x'), [y]: wordsOf('y') })
    await run(how, (disk) => disk.swap(x, y))
    expect(await shows()).toEqual({ [x]: [y, wordsOf('x')], [y]: [x, wordsOf('y')] })
  })
  test('files of one time and size are read when they are told of', async () => {
    const { run, shows, disk } = await outsideWorld()
    for (const path of disk.files.keys()) disk.times.set(path, 500)
    await run('closed', () => Promise.resolve())
    await run('open', (outside) => outside.swap(A, B))
    expect(await shows()).toEqual({ ...stay, [A]: [B, wordsOf('A')], [B]: [A, wordsOf('B')] })
  })
  test.each([
    ['renamed and edited', 'D.md', 'C edited\n'],
    ['given other capitals', 'c.md', wordsOf('C')],
  ])('a note %s in the same news as a swap stays the same note', async (_, to, words) => {
    const { run, shows } = await outsideWorld()
    await run('open', async (disk) => {
      await disk.swap(A, B)
      await disk.mv(C, 'aside')
      await disk.mv('aside', to)
      await disk.type(to, words)
    })
    expect(await shows()).toEqual({ [A]: [B, wordsOf('A')], [B]: [A, wordsOf('B')], [C]: [to, words] })
  })
  test.each([
    ['empty', '', ''],
    ['edited too', wordsOf('C'), 'C edited\n'],
  ])('notes renamed in a folder that is renamed too stay the same notes, one %s', async (_, was, is) => {
    const { run, news, onDisk, space, ids } = await outsideWorld({ 'T/B.md': wordsOf('B'), 'T/C.md': was })
    await run('open', async (disk) => {
      await disk.mv('T', 'S')
      await disk.mv('S/B.md', 'S/Z.md')
      await disk.mv('S/C.md', 'S/Y.md')
      if (is !== was) await disk.type('S/Y.md', is)
    })
    expect(news()).toEqual([
      'renamed T S',
      'renamed S/C.md S/Y.md',
      'renamed S/B.md S/Z.md',
      ...(is === was ? [] : ['modified S/Y.md']),
    ])
    expect(onDisk()).toEqual({ 'S/Z.md': wordsOf('B'), 'S/Y.md': is })
    const now = ['S', 'S/Z.md', 'S/Y.md'].map((path) => space().heldAt(path)?.id)
    expect(now).toEqual(['T', 'T/B.md', 'T/C.md'].map((path) => ids[path]))
  })
  const FOLDERS: Record<string, [Case[1], string[], Record<string, string>]> = {
    'two folders renamed in a row': [
      async (disk) => {
        await disk.mv('R', 'S')
        await disk.mv('T', 'R')
      },
      ['renamed R S', 'renamed T R'],
      { R: 'S', 'R/A.md': 'S/A.md', 'R/E.md': 'S/E.md', T: 'R', 'T/A.md': 'R/A.md', 'A.md': 'A.md' },
    ],
    'a folder in the place of the one it was in': [
      async (disk) => {
        await disk.mv('T', 'R/T')
        await disk.mv('R', 'S')
        await disk.mv('S/T', 'R')
      },
      ['renamed R S', 'renamed T R'],
      { R: 'S', 'R/A.md': 'S/A.md', 'R/E.md': 'S/E.md', T: 'R', 'T/A.md': 'R/A.md', 'A.md': 'A.md' },
    ],
    'a folder copied, and the first removed': [
      async (disk) => {
        await disk.type('S/A.md', 'in T\n')
        await disk.rm('T/A.md')
        await disk.rmdir('T')
      },
      ['created S', 'created S/A.md', 'removed T'],
      { R: 'R', 'R/A.md': 'R/A.md', 'R/E.md': 'R/E.md', T: 'S', 'T/A.md': 'S/A.md', 'A.md': 'A.md' },
    ],
    'a folder renamed and its name used again': [
      async (disk) => {
        await disk.mv('R', 'S')
        await disk.mv('A.md', 'R/A.md')
      },
      ['renamed R S', 'created R', 'renamed A.md R/A.md'],
      { R: 'S', 'R/A.md': 'S/A.md', 'R/E.md': 'S/E.md', T: 'T', 'T/A.md': 'T/A.md', 'A.md': 'R/A.md' },
    ],
    'notes that go on in a row after their folder was renamed': [
      async (disk) => {
        await disk.mv('R', 'S')
        await disk.mv('S/A.md', 'R/A.md')
        await disk.mv('A.md', 'S/A.md')
      },
      ['renamed R S', 'created R', 'renamed S/A.md R/A.md', 'renamed A.md S/A.md'],
      { R: 'S', 'R/A.md': 'R/A.md', 'R/E.md': 'S/E.md', T: 'T', 'T/A.md': 'T/A.md', 'A.md': 'S/A.md' },
    ],
  }
  test.each(Object.entries(FOLDERS))('%s: each note stays with its file', async (_, [act, said, goes]) => {
    const stood = { 'A.md': 'top\n', 'R/A.md': 'in R\n', 'R/E.md': '', 'T/A.md': 'in T\n' }
    const { run, news, onDisk, space, ids, tabs } = await outsideWorld(stood)
    await run('open', act)
    expect(news()).toEqual(said)
    const now = Object.entries(ids).map(([was, id]) => [was, space().entries.get(id)?.local_path])
    expect(Object.fromEntries(now)).toEqual(goes)
    expect(onDisk()).toEqual(Object.fromEntries(Object.entries(stood).map(([was, words]) => [goes[was], words])))
    for (const was of Object.keys(stood)) expect(tabs()[was]).toBe(goes[was])
  })
  test('a folder given the name of a removed one in other capitals keeps its notes, and what follows goes by the disk', async () => {
    const stood = {
      'P/x.md': 'in P\n',
      'P/z.md': 'more in P\n',
      'Q/x.md': 'in Q\n',
      'Q/y.md': 'more in Q\n',
      'R/A.md': 'in R\n',
    }
    const { run, news, onDisk, space, ids, shows } = await outsideWorld(stood)
    await run('open', async (disk) => {
      await disk.rm('Q/x.md')
      await disk.rm('Q/y.md')
      await disk.rmdir('Q')
      await disk.mv('P', 'q')
      await disk.mv('q/x.md', 'R/n.md')
    })
    expect(news()).toEqual(['removed Q', 'renamed P q', 'renamed q/x.md R/n.md'])
    const at = (was: string) => space().entries.get(ids[was]!)?.local_path.toLowerCase()
    expect([at('P/x.md'), at('P/z.md'), at('Q/x.md'), at('Q/y.md')]).toEqual(['r/n.md', 'q/z.md', '', ''])
    await run('closed', () => Promise.resolve())
    expect(onDisk()).toEqual({ 'q/z.md': 'more in P\n', 'R/n.md': 'in P\n', 'R/A.md': 'in R\n' })
    expect(await shows()).toMatchObject({ 'P/x.md': ['n.md', 'in P\n'], 'P/z.md': ['z.md', 'more in P\n'] })
  })
  const OTHER_CAPITALS = { 'A.md': 'one\n', 'P/x.md': 'p x\n', 'Q/x.md': 'q x\n', 'R/x.md': 'two\n' }
  const otherCapitals = async (disk: OutsideWorld['outside']) => {
    await disk.rm('Q/x.md')
    await disk.rmdir('Q')
    await disk.mv('P', 'q')
  }
  test('files of one time and size are read when what is told before them cannot be followed', async () => {
    const { run, shows, disk } = await outsideWorld(OTHER_CAPITALS)
    for (const path of disk.files.keys()) disk.times.set(path, 500)
    await run('closed', () => Promise.resolve())
    await run('open', async (outside) => {
      await otherCapitals(outside)
      await outside.swap('A.md', 'R/x.md')
    })
    expect(await shows()).toMatchObject({ 'A.md': ['x.md', 'one\n'], 'R/x.md': ['A.md', 'two\n'] })
  })
  test('a removed note is not taken for one renamed out of the folder that has its name now', async () => {
    const { run, space, ids } = await outsideWorld(OTHER_CAPITALS)
    await run('open', async (disk) => {
      await otherCapitals(disk)
      await disk.mv('q/x.md', 'R/n.md')
      await disk.type('R/n.md', 'later\n')
      await disk.swap('A.md', 'R/x.md')
    })
    const now = space().heldAt('R/n.md')
    expect(now).toBeTruthy()
    expect(Object.values(ids)).not.toContain(now?.id)
  })
  test('a removal the disk does not show leaves no note without its file', async () => {
    const { run, news, onDisk, space } = await outsideWorld({ 'C.md': '', 'T/A.md': '', 'T/B.md': 'in T\n' })
    await run('open', async (disk) => {
      await disk.mv('T', 's')
      await disk.rm('s/A.md')
      await disk.mv('C.md', 'T/a.md')
    })
    expect(news()).toEqual(['removed T/A.md', 'renamed T s', 'created T', 'renamed C.md T/a.md'])
    const held = [...space().entries.values()].filter((one) => one.kind === 'note' && one.local_path && !one.deleted)
    const lower = (paths: string[]) => paths.map((path) => path.toLowerCase()).sort()
    expect(lower(held.map((one) => one.local_path))).toEqual(lower(Object.keys(onDisk())))
  })
  test('two empty notes renamed in a row leave every file at the name it was given', async () => {
    const { run, onDisk } = await outsideWorld({ 'A.md': '', 'B.md': '' })
    await run('open', async (disk) => {
      await disk.mv('A.md', 'C.md')
      await disk.mv('B.md', 'A.md')
    })
    expect(onDisk()).toEqual({ 'A.md': '', 'C.md': '' })
  })
  test.each(['open', 'closed'] as const)('words in two places show nothing, while it is %s', async (how) => {
    const { run, shows } = await outsideWorld()
    await run(how, async (disk) => {
      await disk.type('D.md', wordsOf('A'))
      await disk.type('E.md', wordsOf('A'))
      await disk.type(A, 'A edited\n')
    })
    expect(await shows()).toMatchObject({ ...stay, [A]: [A, 'A edited\n'] })
  })
  test.each(['open', 'closed'] as const)('an empty note leaves nothing to know it by, while it is %s', async (how) => {
    const { run, shows } = await outsideWorld({ ...THREE, [A]: '\n' })
    await run(how, (disk) => disk.swap(A, B))
    expect(await shows()).toEqual({ [B]: [A, wordsOf('B')], [C]: is('C'), new: [B, '\n'] })
  })
  test('of two notes of the same words, one gone and one renamed while closed, neither is guessed', async () => {
    const { run, shows } = await outsideWorld({ [A]: wordsOf('A'), [B]: wordsOf('A'), [C]: wordsOf('C') })
    await run('closed', async (disk) => {
      await disk.rm(B)
      await disk.mv(A, 'D.md')
    })
    expect(await shows()).toEqual({ [C]: is('C'), new: ['D.md', wordsOf('A')] })
  })
  test.each(['open', 'closed'] as const)(
    'a note written again with its own words stays, while it is %s',
    async (how) => {
      const { run, shows, told } = await outsideWorld()
      await run(how, async (disk) => {
        await disk.type(A, wordsOf('A'))
        await disk.mv(C, 'D.md')
      })
      expect(await shows()).toEqual({ [A]: is('A'), [B]: is('B'), [C]: ['D.md', wordsOf('C')] })
      expect(told.filter(({ from }) => from.endsWith(A))).toEqual([])
    },
  )
  test.each(['open', 'closed'] as const)(
    'nothing is saved while swapped notes change places, while it is %s',
    async (how) => {
      const { run, told, tabs } = await outsideWorld()
      await run(how, (disk) => disk.swap(A, B))
      expect(tabs()).toEqual({ [A]: B, [B]: A, [C]: C })
      expect(told.length > 0 && told.every(({ held }) => held)).toBe(true)
    },
  )
  test.each(['open', 'closed'] as const)(
    'a note put over another closes the tab of that one only, while it is %s',
    async (how) => {
      const { run, tabs } = await outsideWorld()
      await run(how, async (disk) => {
        await disk.rm(A)
        await disk.mv(C, A)
      })
      expect(tabs()).toEqual({ [B]: B, [C]: A })
    },
  )
  test('a name the disk cannot hold stays with its note when files are swapped', async () => {
    const { run, engine, account, disk, space } = await outsideWorld({ 'T/x.md': wordsOf('T'), 'R/x.md': wordsOf('R') })
    Object.assign(engine().core.world, { platform: 'windows' })
    const other = await freshDevice(account, 'other')
    expect(await firstPass(other.engine.core, other.space(), null)).toBe(true)
    const pass = async () => {
      for (let round = 0; round < 3; round += 1) for (const one of [other.engine, engine()]) await one.pass('sim')
    }
    await pass()
    for (const folder of ['T', 'R']) {
      const at = `${other.space().row.root}/${folder}/a:b.md`
      await other.disk.typed(at, `${folder} colon\n`)
      await other.engine.foreign(at)
    }
    await pass()
    const held = [...disk.files.keys()].map((path) => path.slice(space().row.root.length + 1))
    const [t, r] = ['T/', 'R/'].map((folder) => held.find((path) => path.startsWith(folder) && !path.endsWith('x.md'))!)
    expect([t, r]).toEqual(['T/a_b.md', 'R/a_b.md'])
    const id = space().heldAt(t!)!.id
    await run('open', (outside) => outside.swap(t!, r!))
    expect(space().heldAt(r!)?.id).toBe(id)
    const { entries } = await account.view()
    expect(entries.filter(({ name }) => name.startsWith('a')).map(({ name }) => name)).toEqual(['a:b.md', 'a:b.md'])
  })
  test('news that cannot be judged is looked at again and folds nothing in', async () => {
    const { run, shows, disk } = await outsideWorld()
    vi.spyOn(disk, 'look').mockRejectedValueOnce(new Error('not now'))
    await run('open', (outside) => outside.swap(A, B))
    expect(await shows()).toEqual({ [A]: [B, wordsOf('A')], [B]: [A, wordsOf('B')], [C]: is('C') })
  })
  test('notes Orden is at work on are not moved, and moved at the next look', async () => {
    const { run, shows, engine } = await outsideWorld()
    const now = engine()
    const follows = now.follows.bind(now)
    const first = vi.fn()
    vi.spyOn(now, 'follows').mockImplementationOnce((...asked) => {
      const busy = vi.spyOn(now, 'ownWork').mockReturnValue(true)
      return follows(...asked)
        .catch((error: unknown) => {
          first()
          throw error
        })
        .finally(() => busy.mockRestore())
    })
    await run('open', (outside) => outside.swap(A, B))
    expect(first).toHaveBeenCalledOnce()
    expect(await shows()).toEqual({ [A]: is('A'), [B]: is('B'), [C]: is('C') })
    await vi.waitFor(async () => {
      await now.pass('sim')
      expect(await shows()).toEqual({ [A]: [B, wordsOf('A')], [B]: [A, wordsOf('B')], [C]: is('C') })
    })
  })
  test('words not saved yet go along with their note when it is swapped', async () => {
    const { run, shows, engine, ids } = await outsideWorld()
    const doc = await engine().hold(ids[A]!)
    await run('open', async (disk) => {
      await disk.swap(A, B)
      doc!.becomes(wordsOf('A'), `${wordsOf('A')}not saved\n`)
    })
    expect(await shows()).toEqual({ ...stay, [A]: [B, `${wordsOf('A')}not saved\n`], [B]: [A, wordsOf('B')] })
  })
})
