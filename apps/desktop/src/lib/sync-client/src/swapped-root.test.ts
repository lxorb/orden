import '../../sync-ports'
import { describe, expect, test, vi } from 'vitest'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { providePort } from '@orden/contracts'
import { recentLog, rootIdentity } from '../../platform/src/api'
import { firstPass, freshDevice, restarted, type V1Space } from '../test/sim-device'
import { watchFolders } from './api'

interface Drive {
  id: string | null
  files: Map<string, string>
  folders: Set<string>
}
interface At {
  id: string | null
  list: () => unknown[]
  heard: (news: unknown) => void
  after: number
  run: (() => void) | null
  refuses: 'nothing' | 'watch' | 'list'
}
const at = vi.hoisted((): At => ({
  id: 'drive',
  list: () => [],
  heard: () => undefined,
  after: 0,
  run: null,
  refuses: 'nothing',
}))
const step = () => {
  at.after -= 1
  if (at.after !== 0 || !at.run) return
  const { run } = at
  at.run = null
  run()
}
providePort('backend.web', {
  invoke: <T>(command: string) => {
    step()
    return command === 'root_identity'
      ? Promise.resolve(at.id as T)
      : Promise.reject(new Error(`${command} is not here`))
  },
})
vi.mock('../../crate/src/api', async (original) => ({
  ...(await original<typeof import('../../crate/src/api')>()),
  scanSpace: () => {
    step()
    return at.refuses === 'list' ? Promise.reject(new Error('would not list in full')) : Promise.resolve(at.list())
  },
  watchSpaces: (_roots: string[], heard: (news: unknown) => void) => {
    at.heard = heard
    return at.refuses === 'watch' ? Promise.reject(new Error('Too many open files')) : Promise.resolve()
  },
}))
const words = (name: string) => `words of ${name}\n`
const NAMES = ['Note 1.md', 'Note 2.md', 'Note 3.md', 'Note 4.md']
async function world(names: readonly string[] = NAMES, device = 'here') {
  const seeded = names.map((name, index) => ({ id: `n${String(index)}`, name, text: words(name) }))
  const account = new ReferenceAccount(new Clock(), seeded)
  const here = await freshDevice(account, device)
  const { disk } = here
  const { root } = here.space().row
  let { engine } = here
  let drive: Drive = { id: 'drive', files: new Map(), folders: new Set() }
  const mount = (next: Drive) => {
    drive.files = new Map(disk.files)
    drive.folders = new Set(disk.folders)
    drive = next
    disk.files.clear()
    disk.folders.clear()
    disk.folders.add(root)
    for (const [path, text] of next.files) disk.files.set(path, text)
    for (const path of next.folders) disk.folders.add(path)
    at.id = next.id
  }
  at.id = 'drive'
  at.run = null
  at.refuses = 'nothing'
  at.list = () => [
    ...[...disk.folders]
      .filter((path) => path !== root)
      .map((path) => ({ path, dir: true, size: 0, mtime: 0, id: null })),
    ...[...disk.files].map(([path, text]) => ({ path, dir: false, size: text.length, mtime: 0, id: null })),
  ]
  here.world.drives = true
  here.world.rootIdentity = rootIdentity
  for (const op of ['look', 'exists', 'holds', 'folder', 'write', 'move', 'remove', 'mkdir'] as const) {
    const real = disk[op].bind(disk) as (...args: unknown[]) => Promise<never>
    Object.assign(disk, { [op]: (...args: unknown[]) => (step(), real(...args)) })
  }
  const ask = here.world.account.ask.bind(here.world.account)
  here.world.account.ask = (route, body, space) => {
    step()
    return ask(route, body, space).then((answer) => (step(), answer))
  }
  let once: () => void = () => undefined
  const watch = async (one: typeof engine) => {
    const watching = await watchFolders({ engine: one, ready: () => true, changed: () => once() })
    return { watching, heard: at.heard }
  }
  let watched = await watch(engine)
  const hear = (news: object) =>
    new Promise<void>((done) => {
      once = done
      watched.heard({ root, changes: [], scan: false, gone: false, ...news })
    })
  const pass = async () => {
    if (at.refuses !== 'watch') await hear({ scan: true })
    for (let round = 0; round < 3; round += 1) await engine.pass('sim')
  }
  const restart = async () => {
    watched.watching.stop()
    engine.stop()
    engine = await restarted(here, engine)
    watched = await watch(engine)
  }
  const space = () => {
    const found = engine.core.spaces.get('sim')
    if (!found) throw new Error('the space is gone')
    return found
  }
  const accountNames = async () => (await account.view()).entries.map((one) => one.name).sort()
  const files = () => [...disk.files.keys()].map((path) => path.slice(root.length + 1)).sort()
  return {
    ...{ account, here, disk, root, mount, hear, pass, restart, space, accountNames, files },
    engine: () => engine,
    drive: () => drive,
  }
}
type World = Awaited<ReturnType<typeof world>>
async function elsewhere(account: ReferenceAccount) {
  const other = await freshDevice(account, 'other')
  const { engine, disk } = other
  const { root } = other.space().row
  expect(await firstPass(engine.core, other.space(), null)).toBe(true)
  const pass = async () => {
    for (let round = 0; round < 3; round += 1) await engine.pass('sim')
  }
  await pass()
  return {
    pass,
    add: async (name: string) => {
      await disk.typed(`${root}/${name}`, words(name))
      await engine.created(`${root}/${name}`, false, words(name))
    },
    move: async (from: string, to: string) => {
      await disk.move(`${root}/${from}`, `${root}/${to}`)
      await engine.moved(`${root}/${from}`, `${root}/${to}`)
    },
    remove: (name: string) => engine.removing(`${root}/${name}`, () => disk.remove(`${root}/${name}`)),
  }
}
const kinds: Record<string, (root: string, names: readonly string[]) => Drive> = {
  empty: () => ({ id: 'mount point', files: new Map(), folders: new Set() }),
  away: () => ({ id: null, files: new Map(), folders: new Set() }),
  copy: (root, names) => ({
    id: 'copy',
    files: new Map(names.map((name) => [`${root}/${name}`, words(name)])),
    folders: new Set([`${root}/Trip`]),
  }),
}
const MOST = 400
async function swappedAt(
  after: number,
  { mount, drive }: World,
  other: Drive,
  run: () => Promise<unknown>,
): Promise<(() => void) | null> {
  const before = drive()
  const swap = vi.fn(() => mount(other))
  at.after = after
  at.run = swap
  await run()
  at.run = null
  return swap.mock.calls.length ? () => mount(before) : null
}
describe('a root that is swapped at any moment of a pass', () => {
  const AFTER = ['A.md', 'New.md', 'Note 3.md', 'Note 4.md', 'Renamed.md', 'Trip']
  const HERE = ['New.md', 'Note 3.md', 'Note 4.md', 'Renamed.md', 'Trip/A.md']
  async function changedElsewhere(account: ReferenceAccount) {
    const other = await elsewhere(account)
    await other.add('New.md')
    await other.add('Trip/A.md')
    await other.move('Note 1.md', 'Renamed.md')
    await other.remove('Note 2.md')
    await other.pass()
    return other
  }
  for (const [kind, made] of Object.entries(kinds)) {
    for (const again of ['back', 'back after a restart']) {
      test(`for one that is ${kind}, then ${again}: nothing is lost or doubled`, { timeout: 300_000 }, async () => {
        const cameBack: number[] = []
        let after = 1
        for (; after < MOST; after += 1) {
          const one = await world()
          expect(await firstPass(one.engine().core, one.space(), null)).toBe(true)
          await one.pass()
          const other = await changedElsewhere(one.account)
          const outside = `${words('Note 4.md')}typed outside\n`
          await one.disk.typed(`${one.root}/Note 4.md`, outside)
          const back = await swappedAt(after, one, made(one.root, [...NAMES, 'New.md', 'Trip/A.md']), one.pass)
          if (!back) break
          back()
          if (again !== 'back') await one.restart()
          await one.pass()
          await one.pass()
          await other.pass()
          const extra = ['Note 1.md', 'Note 2.md']
          const names = await one.accountNames()
          const said = `${kind} at ${String(after)}`
          expect(names, said).toEqual(expect.arrayContaining(AFTER))
          expect(one.files(), said).toEqual(expect.arrayContaining(HERE))
          expect(Object.values((await one.account.view()).texts), said).toContain(outside)
          expect(
            names.filter((name) => !extra.includes(name)),
            said,
          ).toEqual(AFTER)
          if (names.length > AFTER.length || one.files().length > HERE.length) cameBack.push(after)
        }
        expect(after).toBeGreaterThan(40)
        expect(after).toBeLessThan(MOST)
        expect(cameBack, 'only an old copy that was there before the pass brings its old notes').toEqual(
          kind === 'copy' ? [1] : [],
        )
      })
    }
  }
})
describe('a root that is swapped at any moment of a first pass', () => {
  for (const [kind, made] of Object.entries(kinds)) {
    test(
      `for one that is ${kind}: nothing goes but what was deleted, and that stays only if the other root was taken up`,
      {
        timeout: 300_000,
      },
      async () => {
        let after = 1
        let sent = 0
        for (; after < MOST; after += 1) {
          const one = await world()
          const notes: Record<string, V1Space['notes'][string]> = {}
          for (const [index, name] of NAMES.entries()) {
            notes[name] = { id: `n${String(index)}`, version: 1, hash: await one.here.world.digest(words(name)) }
            if (index) await one.disk.typed(`${one.root}/${name}`, words(name))
          }
          await one.disk.typed(`${one.root}/Mine.md`, words('Mine.md'))
          const first = () =>
            firstPass(one.engine().core, one.space(), { cursor: 100, notes, rootId: 'drive' }).catch(() => false)
          let done = false
          const back = await swappedAt(after, one, made(one.root, NAMES), async () => (done = await first()))
          const taken = one.space().rootId === 'copy'
          const said = `${kind} at ${String(after)}`
          if (back) back()
          for (let tries = 0; !done && tries < 3; tries += 1) done = await first()
          expect(done, said).toBe(true)
          for (let round = 0; round < 3; round += 1) await one.pass()
          const names = await one.accountNames()
          expect(names, said).toEqual(expect.arrayContaining(['Mine.md', ...NAMES.slice(1)]))
          expect(one.files(), said).toEqual(names.filter((name) => name !== 'Trip'))
          if (names.includes('Note 1.md')) expect(taken, said).toBe(true)
          else sent += 1
          if (!back) break
        }
        expect(after).toBeGreaterThan(20)
        expect(after).toBeLessThan(MOST)
        expect(sent).toBeGreaterThan(5)
      },
    )
  }
})
describe('a root that was never written down, as after the update,', () => {
  async function updated(refuses: At['refuses'], recorded = false, device = 'here') {
    const one = await world(NAMES, device)
    expect(await firstPass(one.engine().core, one.space(), null)).toBe(true)
    await one.pass()
    if (!recorded) await one.engine().core.commit([{ t: 'delete', table: 'meta', key: 'root:sim' }])
    at.refuses = refuses
    await one.restart()
    expect(one.space().rootId).toBe(recorded ? 'drive' : null)
    return one
  }
  test.each([
    ['nothing', false],
    ['nothing', true],
    ['watch', false],
    ['watch', true],
    ['list', false],
    ['list', true],
  ] as const)('is taken up by a pass when the system refuses %s (written down: %s)', async (refuses, recorded) => {
    const one = await updated(refuses, recorded)
    const other = await elsewhere(one.account)
    await other.add('New.md')
    await other.pass()
    await one.pass()
    expect(one.files()).toEqual(['New.md', ...NAMES])
    await one.disk.typed(`${one.root}/Mine.md`, words('Mine.md'))
    await one.engine().created(`${one.root}/Mine.md`, false, words('Mine.md'))
    await one.pass()
    expect(one.space().rootId).toBe('drive')
    expect(await one.accountNames()).toEqual(['Mine.md', 'New.md', ...NAMES])
    expect(one.files()).toEqual(['Mine.md', 'New.md', ...NAMES])
  })
  test.each([
    ['whole', false],
    ['only in part', true],
  ])(
    'is not taken up on another drive that lists %s, which the log says, until the right one is back',
    async (how, part) => {
      const one = await updated('watch', false, `waits ${how}`)
      const holds = one.disk.holds.bind(one.disk)
      if (part) one.disk.holds = () => Promise.resolve(null)
      const drive = one.drive()
      one.mount({ id: 'other', files: new Map([[`${one.root}/Their.md`, 'theirs\n']]), folders: new Set() })
      await one.pass()
      expect(one.space().rootId).toBeNull()
      expect(one.files()).toEqual(['Their.md'])
      expect(await one.accountNames()).toEqual(NAMES)
      expect(recentLog().filter((line) => line.includes(`${one.root} is not the folder last seen there`))).toHaveLength(
        1,
      )
      one.mount(drive)
      await one.disk.remove(`${one.root}/Note 1.md`)
      await one.pass()
      expect(one.space().rootId).toBe('drive')
      expect(one.files(), 'what was missing comes back').toEqual(NAMES)
      one.disk.holds = holds
    },
  )
})
test('a recorded root that left is waited for by a pass alone, and the log says so once', async () => {
  const one = await world(NAMES, 'left')
  expect(await firstPass(one.engine().core, one.space(), null)).toBe(true)
  await one.pass()
  at.refuses = 'watch'
  await one.restart()
  one.mount({ id: 'mount point', files: new Map(), folders: new Set() })
  await one.pass()
  expect(one.space().rootId).toBe('drive')
  expect(await one.accountNames()).toEqual(NAMES)
  expect(recentLog().filter((line) => line.includes(`${one.root} is not the folder last seen there`))).toHaveLength(1)
})
test('the disk of a space says nothing of another root and changes nothing in it', async () => {
  const one = await world()
  expect(await firstPass(one.engine().core, one.space(), null)).toBe(true)
  const { disk } = one.space()
  const note = `${one.root}/Note 1.md`
  one.mount({ id: 'copy', files: new Map([[note, 'older words\n']]), folders: new Set() })
  expect(await disk.look(note)).toEqual({ kind: 'unread' })
  expect(await disk.exists(`${one.root}/Nothing.md`)).toBe(true)
  expect(await disk.absent(`${one.root}/Nothing.md`)).toBeNull()
  const was = { kind: 'text', text: 'older words\n' } as const
  for (const change of [
    () => disk.write(note, 'words', was),
    () => disk.move(note, `${one.root}/Moved.md`, 'file'),
    () => disk.remove(note, was),
    () => disk.mkdir(`${one.root}/Folder`),
  ])
    await expect(change()).rejects.toThrow('is not there')
  expect([...one.disk.files]).toEqual([[note, 'older words\n']])
  expect([...one.disk.folders]).toEqual([one.root])
})
describe('a file the watch says is gone', () => {
  const removed = (root: string) => ({
    changes: [{ kind: 'removed', path: `${root}/Note 1.md`, dir: false, id: null }],
  })
  async function known(id = 'drive') {
    const one = await world()
    one.drive().id = id
    at.id = id
    expect(await firstPass(one.engine().core, one.space(), null)).toBe(true)
    await one.pass()
    expect(one.space().rootId).toBe(id)
    return one
  }
  test('is not deleted in the account when the root was swapped at any moment of looking', async () => {
    let after = 1
    for (; after < MOST; after += 1) {
      const one = await known()
      const back = await swappedAt(after, one, { id: 'mount point', files: new Map(), folders: new Set() }, () =>
        one.hear(removed(one.root)),
      )
      if (!back) break
      back()
      await one.pass()
      expect(await one.accountNames(), `at ${String(after)}`).toEqual(NAMES)
      expect(one.files()).toEqual(NAMES)
    }
    expect(after).toBeGreaterThan(3)
  })
  test.each([
    ['the root it was last seen in', 'drive', NAMES.slice(1)],
    ['a root that cannot be told from another', '', NAMES],
  ])('from %s: the account has what it should', async (_, id, left) => {
    const one = await known(id)
    await one.disk.remove(`${one.root}/Note 1.md`)
    await one.hear(removed(one.root))
    for (let round = 0; round < 3; round += 1) await one.engine().pass('sim')
    expect(await one.accountNames()).toEqual(left)
  })
})
describe('whatever happens to the root, at whatever moment', () => {
  const chance = (seed: number) => {
    let state = seed
    return (below: number) => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
      return (state >> 8) % below
    }
  }
  test.each(Array.from({ length: 30 }, (_, seed) => seed + 1))(
    'no words go that nobody deleted, through renames, undone deletes, restarts and swaps (run %i)',
    { timeout: 60_000 },
    async (seed) => {
      const pick = chance(seed)
      const all = NAMES.slice(0, 2 + pick(3))
      const one = await world(all)
      const { disk, root } = one
      expect(await firstPass(one.engine().core, one.space(), null)).toBe(true)
      await one.pass()
      const other = await elsewhere(one.account)
      const drive = one.drive()
      const expected = new Set(all.map(words))
      const olds: Drive[] = []
      let made = 0
      const held = async () => Object.values((await one.account.view()).texts)
      const another = (): Drive => {
        const old = olds[pick(olds.length + 1)]
        const holding = old && new Map([...old.files].filter(() => pick(4) > 0))
        switch (pick(6)) {
          case 0:
            return { id: 'mount point', files: new Map(), folders: new Set() }
          case 1:
            return { id: null, files: new Map(), folders: new Set() }
          case 2:
          case 3:
            return holding
              ? { id: `copy ${String((made += 1))}`, files: holding, folders: new Set(old.folders) }
              : drive
          default:
            return drive
        }
      }
      for (let turn = 0; turn < 16; turn += 1) {
        const path = [...disk.files.keys()][pick(Math.max(1, disk.files.size))]
        const name = path?.slice(root.length + 1) ?? ''
        const known = at.id !== null && one.space().rootId === at.id
        const id = known ? one.space().at(name)?.id : undefined
        const to = `${root}/Moved ${String(turn)}.md`
        const gone = async () => {
          await one.pass()
          expect((await one.account.view()).entries.map((entry) => entry.id)).not.toContain(id)
        }
        switch (pick(9)) {
          case 0:
            one.mount(another())
            break
          case 1: {
            const next = another()
            at.after = 1 + pick(60)
            at.run = () => one.mount(next)
            break
          }
          case 2:
            if (!path || !id) break
            expected.delete(disk.files.get(path) ?? '')
            await disk.remove(path)
            await gone()
            break
          case 3: {
            if (!path || !id) break
            const text = disk.files.get(path) ?? ''
            await one.engine().removing(path, () => disk.remove(path).then(() => `bin ${String(turn)}`))
            if (pick(2)) {
              if (pick(2)) await one.pass()
              await disk.typed(path, text)
              expect(await one.engine().restored(path, `bin ${String(turn)}`)).toBe(true)
              break
            }
            expected.delete(text)
            await gone()
            break
          }
          case 4:
            if (!path || !id) break
            await one.engine().moving(path, to, () => disk.move(path, to))
            break
          case 5:
            if (!path) break
            await disk.move(path, to)
            if (pick(2))
              await one.hear({ changes: [{ kind: 'renamed', from: path, path: to, dir: false, size: 1, mtime: 1 }] })
            break
          case 6:
            await other.add(`Trip/There ${String(turn)}.md`)
            expected.add(words(`Trip/There ${String(turn)}.md`))
            break
          case 7:
            await one.restart()
            break
          default:
            olds.push({ id: 'old', files: new Map(disk.files), folders: new Set(disk.folders) })
        }
        await one.pass()
        at.run = null
        await other.pass()
        expect(await held(), `turn ${String(turn)}`).toEqual(expect.arrayContaining([...expected]))
      }
      one.mount(drive)
      for (let round = 0; round < 3; round += 1) await one.pass()
      expect(await held()).toEqual(expect.arrayContaining([...expected]))
      expect([...disk.files.values()]).toEqual(expect.arrayContaining([...expected]))
    },
  )
})
