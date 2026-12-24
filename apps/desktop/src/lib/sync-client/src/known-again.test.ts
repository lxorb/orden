import '../../sync-ports'
import { describe, expect, test, vi } from 'vitest'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { WELCOME } from '@orden/contracts'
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
