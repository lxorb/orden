import '../../sync-ports'
import { hash32 } from '@orden/sync-core'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { expect, test, vi } from 'vitest'
import { freshDevice, restarted } from '../test/sim-device'
import type { Engine } from './engine'
import { firstPass } from './migrate'

const at = vi.hoisted(() => ({ list: (): unknown[] => [] }))
vi.mock('../../crate/src/api', async (original) => ({
  ...(await original<typeof import('../../crate/src/api')>()),
  scanSpace: () => Promise.resolve(at.list()),
}))
const { scanned } = await import('./watching')
const ROOT = '/fresh/here'
const places = (engine: Engine) =>
  Object.fromEntries(
    [...(engine.core.spaces.get('sim')?.entries.values() ?? [])]
      .filter((one) => one.local_path && !one.deleted)
      .map((one) => [one.id, one.local_path]),
  )
async function closed(files: Record<string, string>, change: Record<string, string | null>) {
  const account = new ReferenceAccount(new Clock(), [])
  const device = await freshDevice(account, 'here', files)
  const { disk } = device
  at.list = () => [
    ...[...disk.folders].filter((path) => path !== ROOT).map((path) => ({ path, dir: true, mtime: 0, size: 0 })),
    ...[...disk.files].map(([path, text]) => ({ path, dir: false, mtime: hash32(text), size: text.length })),
  ]
  let { engine } = device
  const look = () => scanned({ engine, ready: () => true, changed: () => undefined }, ROOT)
  expect(await firstPass(engine.core, device.space(), null)).toBe(true)
  await engine.pass('sim')
  await look()
  const before = places(engine)
  engine = await restarted(device, engine)
  for (const [from, to] of Object.entries(change)) {
    if (to === null) await disk.typed(`${ROOT}/${from}`, `${disk.files.get(`${ROOT}/${from}`) ?? ''} more`)
    else if (to) await disk.move(`${ROOT}/${from}`, `${ROOT}/${to}`)
    else if (!disk.files.delete(`${ROOT}/${from}`)) disk.folders.delete(`${ROOT}/${from}`)
  }
  await look()
  const after = places(engine)
  await engine.pass('sim')
  const seen = (await account.view()).entries
  expect(new Set(seen.map((one) => one.id))).toEqual(new Set(Object.keys(after)))
  return Object.entries(before)
    .map(([id, path]) => `${path} -> ${after[id] ?? 'gone'}`)
    .sort()
}
const WORK = { 'Work/a.md': 'first', 'Work/Sub/b.md': 'second', 'c.md': 'third' }
test.each([
  [
    'a folder renamed',
    WORK,
    { Work: 'Job' },
    ['Work -> Job', 'Work/Sub -> Job/Sub', 'Work/Sub/b.md -> Job/Sub/b.md', 'Work/a.md -> Job/a.md', 'c.md -> c.md'],
  ],
  [
    'a folder renamed and a note in it changed',
    WORK,
    { 'Work/a.md': null, Work: 'Job' },
    ['Work -> Job', 'Work/Sub -> Job/Sub', 'Work/Sub/b.md -> Job/Sub/b.md', 'Work/a.md -> Job/a.md', 'c.md -> c.md'],
  ],
  [
    'a folder renamed, and one in it too',
    WORK,
    { 'Work/Sub': 'Work/Deep', Work: 'Job' },
    ['Work -> Job', 'Work/Sub -> Job/Deep', 'Work/Sub/b.md -> Job/Deep/b.md', 'Work/a.md -> Job/a.md', 'c.md -> c.md'],
  ],
  [
    'a folder deleted, and one of its three notes put in another new folder',
    { 'Team/Read.md': 'alike', 'Team/a.md': 'first', 'Team/b.md': 'second' },
    { 'Team/Read.md': 'Mine/Read.md', 'Team/a.md': '', 'Team/b.md': '', Team: '' },
    ['Team -> gone', 'Team/Read.md -> Mine/Read.md', 'Team/a.md -> gone', 'Team/b.md -> gone'],
  ],
  [
    'a folder of one note deleted, and that note put in a new folder with another',
    { 'Team/Read.md': 'alike', 'c.md': 'third' },
    { 'Team/Read.md': 'Mine/Read.md', 'c.md': 'Mine/c.md', Team: '' },
    ['Team -> gone', 'Team/Read.md -> Mine/Read.md', 'c.md -> Mine/c.md'],
  ],
  [
    'a note renamed',
    WORK,
    { 'c.md': 'Work/d.md' },
    [
      'Work -> Work',
      'Work/Sub -> Work/Sub',
      'Work/Sub/b.md -> Work/Sub/b.md',
      'Work/a.md -> Work/a.md',
      'c.md -> Work/d.md',
    ],
  ],
  ['notes of the same words', { 'a.md': 'same', 'b.md': 'same' }, { 'a.md': 'x.md' }, ['a.md -> x.md', 'b.md -> b.md']],
  [
    'two notes of the same words',
    { 'a.md': 'same', 'b.md': 'same' },
    { 'a.md': 'x.md', 'b.md': 'y.md' },
    ['a.md -> gone', 'b.md -> gone'],
  ],
  ['an empty note', { 'a.md': '', 'b.md': 'words' }, { 'a.md': 'x.md' }, ['a.md -> gone', 'b.md -> b.md']],
] as [string, Record<string, string>, Record<string, string | null>, string[]][])(
  '%s while the app was closed',
  async (_what, files, change, now) => {
    expect(await closed(files, change)).toEqual(now)
  },
)
test('a file that does not read stops no other, and is no proof that a note is gone (lxorb/orden-issues#2975)', async () => {
  const device = await freshDevice(new ReferenceAccount(new Clock(), []), 'here', { 'a.md': 'first' })
  const { disk, engine } = device
  at.list = () => [...disk.files].map(([path, text]) => ({ path, dir: false, mtime: hash32(text), size: text.length }))
  const look = () => scanned({ engine, ready: () => true, changed: () => undefined }, ROOT)
  expect(await firstPass(engine.core, device.space(), null)).toBe(true)
  await engine.pass('sim')
  await look()
  const [id = ''] = Object.keys(places(engine))
  await disk.move(`${ROOT}/a.md`, `${ROOT}/x.md`)
  await disk.typed(`${ROOT}/y.md`, 'other')
  const read = disk.look.bind(disk)
  const locked = vi
    .spyOn(disk, 'look')
    .mockImplementation((path) => (path.endsWith('/x.md') ? Promise.resolve({ kind: 'unread' }) : read(path)))
  await look().catch(() => undefined)
  expect(places(engine)[id]).toBe('a.md')
  expect(Object.values(places(engine)).sort()).toEqual(['a.md', 'y.md'])
  locked.mockRestore()
  await look()
  expect(places(engine)[id]).toBe('x.md')
})
