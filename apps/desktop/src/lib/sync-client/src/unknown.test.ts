import '../../sync-ports'
import type { SpaceNews } from '@orden/contracts'
import { hash32 } from '@orden/sync-core'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { describe, expect, test, vi } from 'vitest'
import { freshDevice, leftFrom, type LeftKnown } from '../test/sim-device'
import { firstPass } from './migrate'

const at = vi.hoisted(() => ({ list: (): unknown[] => [] }))
vi.mock('../../crate/src/api', () => ({ scanSpace: () => Promise.resolve(at.list()) }))
const { scanned, watchFolders } = await import('./watching')
const ROOT = '/fresh/here'
type Way = 'will not stat' | 'will not list' | 'will not read'
const under = (path: string, top: string) => path === top || path.startsWith(`${top}/`)

async function spaceOf(files: Record<string, string>) {
  const account = new ReferenceAccount(new Clock(), [])
  const device = await freshDevice(account, 'here', files)
  const { disk, engine } = device
  const shut = new Map<string, Way>()
  const is = (path: string, way: Way, whole = true) =>
    [...shut].some(([top, one]) => one === way && (path === top || (whole && path.startsWith(`${top}/`))))
  const folders = () => [...disk.folders].filter((path) => path.startsWith(`${ROOT}/`))
  const list = () => [
    ...folders()
      .filter((path) => !is(path, 'will not stat'))
      .filter((path) => is(path, 'will not list', false) || !is(path, 'will not list'))
      .map((path) => ({
        path,
        dir: true,
        mtime: 0,
        size: 0,
        ...(is(path, 'will not list', false) ? { unlisted: true } : {}),
      })),
    ...[...disk.files]
      .filter(([path]) => !is(path, 'will not list') && !is(path, 'will not stat'))
      .map(([path, text]) => ({ path, dir: false, mtime: hash32(text), size: text.length })),
    ...[...shut].flatMap(([path, way]) =>
      way === 'will not stat' && (disk.files.has(path) || disk.folders.has(path))
        ? [{ path, dir: false, mtime: 0, size: 0, unlisted: true }]
        : [],
    ),
  ]
  at.list = list
  device.world.list = () => Promise.resolve(list().map((one) => ({ ...one, path: one.path.slice(ROOT.length + 1) })))
  const read = disk.look.bind(disk)
  vi.spyOn(disk, 'look').mockImplementation((path) =>
    [...shut.keys()].some((top) => under(path, top)) ? Promise.resolve({ kind: 'unread' }) : read(path),
  )
  const look = () => scanned({ engine, ready: () => true, changed: () => undefined }, ROOT).catch(() => undefined)
  const pass = () => engine.pass('sim')
  const live = async () => new Set((await account.view()).entries.map((one) => one.id))
  const move = (from: string, to: string) => disk.move(`${ROOT}/${from}`, `${ROOT}/${to}`)
  return { account, device, engine, disk, folders, shut, look, pass, live, move }
}
async function synced(files: Record<string, string>) {
  const space = await spaceOf(files)
  expect(await firstPass(space.engine.core, space.device.space(), null)).toBe(true)
  await space.pass()
  await space.look()
  return space
}
const FILES = { 'Work/a.md': 'first', 'Work/b.md': 'secondly', 'c.md': 'third' }
const CASES: [string, string, string, Way][] = [
  ['c.md', 'x.md', 'x.md', 'will not read'],
  ['c.md', 'x.md', 'x.md', 'will not stat'],
  ['Work', 'Job', 'Job/a.md', 'will not stat'],
  ['Work', 'Job', 'Job', 'will not stat'],
  ['Work', 'Job', 'Job', 'will not read'],
  ['Work', 'Job', 'Job', 'will not list'],
  ['c.md', 'Work/x.md', 'Work', 'will not list'],
]
test.each(CASES)(
  '%s moved to %s while %s %s deletes no note on the account (lxorb/orden-issues#2992)',
  async (from, to, place, way) => {
    const { shut, look, pass, live, move } = await synced(FILES)
    const notes = await live()
    await move(from, to)
    shut.set(`${ROOT}/${place}`, way)
    await look()
    await pass()
    expect(await live()).toEqual(notes)
    shut.clear()
    await look()
    await pass()
    for (const id of notes) expect(await live()).toContain(id)
  },
)
test.each<[string, Way]>([
  ['lost+found', 'will not stat'],
  ['lost+found', 'will not list'],
  ['old.md', 'will not read'],
])(
  'while %s never reads and a note is missing, a new note still reaches the account (lxorb/orden-issues#3040)',
  async (place, way) => {
    const { account, disk, shut, look, pass, live } = await synced(FILES)
    const notes = await live()
    if (way === 'will not read') await disk.typed(`${ROOT}/${place}`, 'in an old encoding')
    else disk.folders.add(`${ROOT}/${place}`)
    shut.set(`${ROOT}/${place}`, way)
    disk.files.delete(`${ROOT}/c.md`)
    await disk.typed(`${ROOT}/New.md`, 'made while Orden was closed')
    await look()
    await pass()
    const after = await account.view()
    expect(Object.values(after.texts).join('')).toContain('made while Orden was closed')
    for (const id of notes) expect(await live()).toContain(id)
  },
)
test.each([
  ['Work/a.md', 1],
  ['Work/x.md', 2],
])(
  'when %s fails in a look, every other file is still judged and no note is deleted (lxorb/orden-issues#2975)',
  async (bad, made) => {
    const { account, engine, disk, look, pass, live, move } = await synced(FILES)
    const notes = await live()
    await disk.typed(`${ROOT}/Work/a.md`, 'first, and more')
    await move('Work/b.md', 'Work/x.md')
    await disk.typed(`${ROOT}/c.md`, 'third, and more')
    await disk.typed(`${ROOT}/New.md`, 'made while Orden was closed')
    const fails = (path: string) => path === `${ROOT}/${bad}`
    const no = () => Promise.reject(new Error('whether it is there is not known'))
    const foreign = engine.foreign.bind(engine)
    const follows = engine.follows.bind(engine)
    const spies = [
      vi.spyOn(engine, 'foreign').mockImplementation((...asked) => (fails(asked[0]) ? no() : foreign(...asked))),
      vi
        .spyOn(engine, 'follows')
        .mockImplementation((space, goers) =>
          goers.some(({ to }) => fails(space.full(to))) ? no() : follows(space, goers),
        ),
    ]
    await look()
    await pass()
    const words = Object.values((await account.view()).texts).join('')
    for (const one of ['third, and more', 'made while Orden was closed']) expect(words).toContain(one)
    for (const id of notes) expect(await live()).toContain(id)
    for (const spy of spies) spy.mockRestore()
    await look()
    await pass()
    for (const id of notes) expect(await live()).toContain(id)
    expect((await live()).size).toBe(notes.size + made)
  },
)
test('a note v1 knew, renamed while the app was closed and not readable at the first pass, is not deleted (lxorb/orden-issues#2992)', async () => {
  const { engine, device, shut, pass, live, move, disk } = await synced({ 'c.md': 'third' })
  const [entry] = device.space().entries.values()
  if (!entry) throw new Error('no note')
  const notes = await live()
  const tracked = { id: entry.id, version: 1, hash: await engine.core.world.digest('third') }
  const v1 = { cursor: 100, rootId: 'disk', notes: { 'c.md': tracked } } as unknown as LeftKnown
  await move('c.md', 'x.md')
  await disk.typed(`${ROOT}/d.md`, 'another')
  shut.set(`${ROOT}/x.md`, 'will not read')
  expect(await firstPass(engine.core, device.space(), v1)).toBe(true)
  await pass()
  for (const id of notes) expect(await live()).toContain(id)
})
test('whatever does not read, whenever, while files and folders move, the account keeps every note (lxorb/orden-issues#2992)', async () => {
  const ways: Way[] = ['will not stat', 'will not read', 'will not list']
  for (let seed = 1; seed <= 60; seed += 1) {
    let turn = 0
    const pick = (many: number) => (hash32(`${String(seed)} ${String((turn += 1))}`) >>> 0) % many
    const names = Array.from({ length: 14 }, (_, n) => `${n % 3 ? `F${String(n % 3)}/` : ''}n${String(n)}.md`)
    const files = Object.fromEntries(names.map((name, n) => [name, `words ${'x'.repeat(n)}`]))
    const { device, disk, folders, shut, look, pass, live, move } = await synced(files)
    const notes = [...device.space().entries.values()].flatMap(({ id, kind, name, written_hash: words }) =>
      kind === 'folder' ? [] : [{ id, name, words }],
    )
    for (let step = 0; step < 12; step += 1) {
      const all = [...disk.files.keys(), ...folders()].sort()
      const one = all[pick(all.length)] ?? ''
      const into = folders().filter((path) => !under(path, one))[pick(folders().length + 1)] ?? ROOT
      const to = `${into}/m${String(step)}${disk.files.has(one) ? '.md' : ''}`
      const act = pick(6)
      const way = ways[pick(disk.files.has(one) ? 2 : 3)]
      if (act < 2) await move(one.slice(ROOT.length + 1), to.slice(ROOT.length + 1))
      else if (act === 2 && way) shut.set(one, way)
      else if (act === 3) shut.clear()
      else if (act > 3) await look()
      if (act === 5) await pass()
    }
    shut.clear()
    for (let last = 0; last < 2; last += 1) {
      await look()
      await pass()
    }
    const left = await live()
    const twins = (words: string | null) =>
      [...device.space().entries.values()].filter((one) => one.written_hash === words && left.has(one.id)).length
    const lost = notes.filter(({ id, words }) => !left.has(id) && twins(words) < 2).map(({ name }) => name)
    expect({ seed, lost }).toEqual({ seed, lost: [] })
  }
})
describe('a note renamed to a name Orden does not show', () => {
  const [HERE, THERE] = ['/fresh/here', '/fresh/there']
  const COPY = `assets/${'ab'.repeat(32)}.md`
  const NAMES = ['.a.md', COPY]

  async function twoOf(files: Record<string, string>) {
    const account = new ReferenceAccount(new Clock(), [])
    const here = await freshDevice(account, 'here', files)
    const { disk, engine, world } = here
    const stamped = (path: string, text: string) => ({
      path,
      dir: false,
      mtime: hash32(text),
      size: text.length,
      mark: String(hash32(text)),
      id: null,
    })
    const all = () => [...disk.files].map(([path, text]) => stamped(path, text))
    const shown = () => all().filter(({ path }) => !path.slice(HERE.length).includes('/.'))
    at.list = shown
    Object.assign(world, {
      list: () => Promise.resolve(shown().map((one) => ({ ...one, path: one.path.slice(HERE.length + 1) }))),
      unshownIn: (_root: string, folder: string) =>
        Promise.resolve(
          all().flatMap(({ path, mtime, size }) => {
            const name = path.slice(folder.length + 1)
            return path.startsWith(`${folder}/`) && !name.includes('/')
              ? [{ name, mtime, size, hidden: name.startsWith('.') }]
              : []
          }),
        ),
    })
    const how = { engine, ready: () => true, changed: () => undefined }
    const look = () => scanned(how, HERE)
    let heard: (news: SpaceNews) => void = () => undefined
    const tell = vi.fn()
    const heardBy = async (hears: () => unknown) => {
      tell.mockClear()
      const done = await hears()
      await vi.waitFor(() => {
        expect(tell).toHaveBeenCalled()
      })
      return done
    }
    const hear = (hears: typeof heard) => {
      heard = hears
      return Promise.resolve(() => undefined)
    }
    const open = () => heardBy(() => watchFolders({ ...how, hear, tell }))
    const move = (from: string, to: string) => disk.move(`${HERE}/${from}`, `${HERE}/${to}`)
    const batch = (changes: SpaceNews['changes']) =>
      heardBy(() => {
        heard({ root: HERE, changes, scan: false, gone: false })
      })
    const told = async (from: string, to: string, kind: 'renamed' | 'created') => {
      const path = `${HERE}/${to}`
      const one = stamped(path, disk.files.get(path) ?? '')
      const change = kind === 'renamed' ? { ...one, kind, from: `${HERE}/${from}` } : { ...one, kind }
      await batch([change])
    }
    expect(await firstPass(engine.core, here.space(), null)).toBe(true)
    await engine.pass('sim')
    await look()
    const there = await freshDevice(account, 'there')
    expect(await firstPass(there.engine.core, there.space(), null)).toBe(true)
    const passes = async () => {
      for (let n = 0; n < 2; n += 1) for (const one of [engine, there.engine]) await one.pass('sim')
    }
    await passes()
    const live = async () => (await account.view()).entries.map((one) => one.id)
    return { account, here, there, disk, engine, look, open, move, told, batch, stamped, passes, live }
  }
  type Two = Awaited<ReturnType<typeof twoOf>>
  const WAYS: [string, (two: Two, from: string, to: string) => Promise<void>][] = [
    [
      'closed',
      async ({ move, look }, from, to) => {
        await move(from, to)
        await look()
      },
    ],
    [
      'open',
      async ({ open, move, told }, from, to) => {
        await open()
        await move(from, to)
        await told(from, to, from === 'a.md' ? 'renamed' : 'created')
      },
    ],
  ]
  const CASES = WAYS.flatMap(([when, renames]) => NAMES.map((name) => [name, when, renames] as const))
  test.each(CASES)(
    'a note renamed to %s with Orden %s stays a note, and syncs again under its own name (lxorb/orden-issues#3032)',
    async (name, _when, renames) => {
      const two = await twoOf({ 'a.md': 'one\n\ntwo\n\nthree', 'b.md': 'other' })
      const { account, there, disk, look, passes, live } = two
      const notes = await live()
      await renames(two, 'a.md', name)
      await passes()
      expect(await live()).toEqual(notes)
      expect(there.disk.files.get(`${THERE}/a.md`)).toBe('one\n\ntwo\n\nthree')
      await disk.typed(`${HERE}/${name}`, 'one here\n\ntwo\n\nthree')
      await there.disk.typed(`${THERE}/a.md`, 'one\n\ntwo\n\nthree there')
      await there.engine.foreign(`${THERE}/a.md`)
      await passes()
      await look()
      await passes()
      expect(await live()).toEqual(notes)
      expect([...disk.files]).toEqual([
        [`${HERE}/b.md`, 'other'],
        [`${HERE}/${name}`, 'one here\n\ntwo\n\nthree'],
      ])
      await renames(two, name, 'a.md')
      await passes()
      expect(await live()).toEqual(notes)
      const both = 'one here\n\ntwo\n\nthree there'
      expect(Object.values((await account.view()).texts).sort()).toEqual([both, 'other'])
      for (const [files, root] of [
        [disk.files, HERE],
        [there.disk.files, THERE],
      ] as const)
        expect(files.get(`${root}/a.md`)).toBe(both)
      await disk.remove(`${HERE}/a.md`)
      await look()
      await passes()
      expect(Object.values((await account.view()).texts)).toEqual(['other'])
    },
  )

  test.each(WAYS)(
    'a note moved into .trash with Orden %s is still deleted (lxorb/orden-issues#3032)',
    async (_when, renames) => {
      const two = await twoOf({ 'a.md': 'one', 'b.md': 'other' })
      await renames(two, 'a.md', '.trash/a.md')
      await two.passes()
      expect(Object.values((await two.account.view()).texts)).toEqual(['other'])
      expect([...two.there.disk.files.values()]).toEqual(['other'])
    },
  )
  test('a note edited and renamed out of sight in one go is not deleted (lxorb/orden-issues#3032)', async () => {
    const { account, disk, open, move, told, passes, look } = await twoOf({ 'a.md': 'one' })
    await open()
    await disk.typed(`${HERE}/a.md`, 'one and more')
    await move('a.md', '.a.md')
    await told('a.md', '.a.md', 'renamed')
    await passes()
    await look()
    await passes()
    expect(Object.values((await account.view()).texts)).toEqual(['one'])
    await move('.a.md', 'a.md')
    await look()
    await passes()
    expect(Object.values((await account.view()).texts)).toEqual(['one and more'])
  })
  test('a note out of sight here that is renamed on another device is so here once it is back (lxorb/orden-issues#3032)', async () => {
    const { there, disk, move, look, passes, live } = await twoOf({ 'a.md': 'one' })
    await move('a.md', '.a.md')
    await look()
    await there.disk.move(`${THERE}/a.md`, `${THERE}/c.md`)
    await there.engine.moved(`${THERE}/a.md`, `${THERE}/c.md`)
    await passes()
    await look()
    await passes()
    expect([...disk.files]).toEqual([[`${HERE}/.a.md`, 'one']])
    await move('.a.md', 'a.md')
    await look()
    await passes()
    await look()
    await passes()
    expect([...disk.files.keys()]).toEqual([`${HERE}/c.md`])
    expect([...there.disk.files.keys()]).toEqual([`${THERE}/c.md`])
    expect(await live()).toHaveLength(1)
  })
  test.each(['before', 'after'])(
    'a note renamed out of sight %s signing out is still there after signing in (lxorb/orden-issues#3032)',
    async (when) => {
      const { account, here, disk, engine, move, look, passes, live } = await twoOf({ 'a.md': 'one', 'b.md': 'other' })
      const notes = await live()
      if (when === 'before') {
        await move('a.md', '.a.md')
        await look()
        await disk.typed(`${HERE}/.a.md`, 'one here')
      }
      const left = (await leftFrom(engine.core))[HERE] ?? null
      if (when === 'after') await move('a.md', '.a.md')
      engine.core.startOver(here.space().id)
      expect(await firstPass(engine.core, here.space(), left)).toBe(true)
      await passes()
      expect(await live()).toEqual(notes)
      expect(Object.values((await account.view()).texts).sort()).toEqual(['one', 'other'])
      expect(disk.files.get(`${HERE}/.a.md`)).toBe(when === 'before' ? 'one here' : 'one')
    },
  )

  test('a note is not deleted while its folder will not say what is in it (lxorb/orden-issues#3032)', async () => {
    const { here, disk, look, passes, live } = await twoOf({ 'a.md': 'one', 'b.md': 'other' })
    const notes = await live()
    const asked = vi.spyOn(here.world, 'unshownIn').mockResolvedValue(null)
    await disk.remove(`${HERE}/a.md`)
    await look()
    await passes()
    expect(await live()).toEqual(notes)
    asked.mockRestore()
    await look()
    await passes()
    expect(await live()).toHaveLength(1)
  })

  test('a note out of sight whose file could not be taken away stays out of sight (lxorb/orden-issues#3032)', async () => {
    const { here, disk, move, look, passes, live } = await twoOf({ 'a.md': 'one' })
    const notes = await live()
    await move('a.md', '.a.md')
    await look()
    await disk.typed(`${HERE}/.a.md`, 'one here')
    const entry = here.space().heldAt('a.md')
    const fails = () => Promise.reject(new Error('it is not there'))
    await expect(entry && here.space().leaves(entry, fails)).rejects.toThrow('it is not there')
    await look()
    await passes()
    expect(await live()).toEqual(notes)
  })
  test('a note deleted elsewhere while out of sight here makes room for a new one of its name (lxorb/orden-issues#3032)', async () => {
    const { account, there, disk, move, look, passes } = await twoOf({ 'a.md': 'one' })
    await move('a.md', '.a.md')
    await look()
    await there.disk.remove(`${THERE}/a.md`)
    await there.engine.removed(`${THERE}/a.md`)
    await passes()
    await there.disk.typed(`${THERE}/a.md`, 'a new note')
    await there.engine.foreign(`${THERE}/a.md`)
    await passes()
    expect(Object.fromEntries(disk.files)).toEqual({ [`${HERE}/.a.md`]: 'one', [`${HERE}/a.md`]: 'a new note' })
    expect(Object.values((await account.view()).texts)).toEqual(['a new note'])
  })
  test.each(['removed', 'renamed'] as const)(
    'a note told of as %s among changes that need a look at everything is not deleted (lxorb/orden-issues#3032)',
    async (kind) => {
      const two = await twoOf({ 'a.md': 'one', 'c.md': 'three' })
      const { disk, open, move, batch, stamped, passes, live } = two
      const notes = await live()
      await open()
      const now = kind === 'renamed' ? 'one and more' : 'one'
      await disk.typed(`${HERE}/a.md`, now)
      await move('a.md', '.a.md')
      const gone = (name: string) => ({ kind: 'removed' as const, path: `${HERE}/${name}`, dir: false, id: null })
      await batch([
        gone('c.md'),
        kind === 'renamed' ? { ...stamped(`${HERE}/.a.md`, now), kind, from: `${HERE}/a.md` } : gone('a.md'),
      ])
      await passes()
      expect(await live()).toEqual(notes)
    },
  )
})
