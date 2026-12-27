import '../../sync-ports'
import { hash32 } from '@orden/sync-core'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { expect, test, vi } from 'vitest'
import { freshDevice, type LeftKnown } from '../test/sim-device'
import { firstPass } from './migrate'

const at = vi.hoisted(() => ({ list: (): unknown[] => [] }))
vi.mock('../../crate/src/api', () => ({ scanSpace: () => Promise.resolve(at.list()) }))
const { scanned } = await import('./watching')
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
