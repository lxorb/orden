import '../../sync-ports'
import { describe, expect, test, vi } from 'vitest'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { providePort } from '@orden/contracts'
import { recentLog, rootIdentity } from '../../platform/src/api'
import { firstPass, freshDevice, mirrorsFrom, restarted, saidIn, type V1Space } from '../test/sim-device'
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
    ...[...disk.files, ...disk.bytes].map(([path, { length }]) => ({
      path,
      dir: false,
      size: length,
      mtime: 0,
      id: null,
    })),
  ]
  here.world.drives = true
  here.world.rootIdentity = rootIdentity
  here.world.said = saidIn(account)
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
    edit: async (name: string, text: string) => {
      await disk.typed(`${root}/${name}`, text)
      await engine.foreign(`${root}/${name}`)
    },
    files: () => Object.fromEntries([...disk.files].map(([path, text]) => [path.slice(root.length + 1), text])),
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
        const asked: number[] = []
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
          const names = await one.accountNames()
          const said = `${kind} at ${String(after)}`
          expect(names, said).toEqual(AFTER)
          expect(one.files(), said).toEqual(HERE)
          const { held } = one.engine().core
          if (held.size) {
            asked.push(after)
            expect(held.get('n3')?.against, said).toMatchObject({ t: 'file', local: outside })
          } else expect(Object.values((await one.account.view()).texts), said).toContain(outside)
        }
        expect(after).toBeGreaterThan(40)
        expect(after).toBeLessThan(MOST)
        expect(asked, 'words typed before the copy came and seen only after it went are asked about').toEqual(
          kind === 'copy' ? [1] : [],
        )
      })
    }
  }
})
describe('an older copy that took the place of the space', () => {
  const inside = ['Dir/A.md', 'Dir/B.md']
  async function aged() {
    const one = await world([...NAMES, 'Same.md'])
    expect(await firstPass(one.engine().core, one.space(), null)).toBe(true)
    const other = await elsewhere(one.account)
    for (const name of inside) await other.add(name)
    await other.pass()
    await one.pass()
    const old: Drive = { id: 'copy', files: new Map(one.disk.files), folders: new Set(one.disk.folders) }
    const typed = `${words('Note 1.md')}typed since\n`
    await one.disk.typed(`${one.root}/Note 1.md`, typed)
    await one.pass()
    await other.pass()
    await other.edit('Note 2.md', 'shorter\n')
    await other.pass()
    await other.edit('Note 4.md', 'last words before it was deleted\n')
    await other.pass()
    await one.pass()
    await other.remove('Note 4.md')
    await other.move('Note 3.md', 'Renamed.md')
    await other.move('Dir', 'Folder')
    await other.remove('Folder/B.md')
    await other.add('Kept/C.md')
    await other.pass()
    await one.pass()
    const now = {
      'Note 1.md': typed,
      'Note 2.md': 'shorter\n',
      'Renamed.md': words('Note 3.md'),
      'Same.md': words('Same.md'),
      'Folder/A.md': words('Dir/A.md'),
      'Kept/C.md': words('Kept/C.md'),
    }
    const local = () => Object.fromEntries(one.files().map((name) => [name, one.disk.files.get(`${one.root}/${name}`)]))
    expect(other.files()).toEqual(now)
    expect(local()).toEqual(now)
    return { one, other, old, now, local }
  }
  test.each([false, true])('changes nothing on any device and takes the newer words (restart: %s)', async (again) => {
    const { one, other, old, now, local } = await aged()
    const before = await one.account.view()
    one.mount(old)
    if (again) await one.restart()
    await one.pass()
    await one.pass()
    await other.pass()
    expect(other.files()).toEqual(now)
    expect(local()).toEqual(now)
    const after = await one.account.view()
    expect(after.entries).toEqual(before.entries)
    expect(after.texts).toEqual(before.texts)
    expect(one.engine().core.held.size).toBe(0)
    expect(one.disk.kept.map(({ text }) => text)).toEqual(expect.arrayContaining(['Note 1.md', 'Note 2.md'].map(words)))
  })
  test('has the words the account never had asked about, and a new note in it is taken', async () => {
    const { one, other, old, now, local } = await aged()
    const mine = 'typed in the copy\n'
    old.files.set(`${one.root}/Note 2.md`, mine)
    old.files.set(`${one.root}/Mine.md`, words('Mine.md'))
    one.mount(old)
    await one.pass()
    await one.pass()
    await other.pass()
    const more = { ...now, 'Mine.md': words('Mine.md') }
    expect(other.files()).toEqual(more)
    expect(local()).toEqual({ ...more, 'Note 2.md': mine })
    expect([...one.engine().core.held.keys()]).toEqual(['n1'])
    await one.engine().held.answer('n1', 'mine')
    await one.pass()
    await other.pass()
    expect(other.files()['Note 2.md']).toBe(mine)
  })
  test('has every other words asked about when the account cannot say what it once held', async () => {
    const { one, other, old, now } = await aged()
    one.here.world.said = () => Promise.resolve(new Set())
    one.mount(old)
    await one.pass()
    await other.pass()
    expect(other.files()).toEqual({ ...now, 'Note 4.md': words('Note 4.md') })
    expect([...one.engine().core.held.keys()].sort()).toEqual(['n0', 'n1'])
  })
  test('is not what one file put back to its older words by hand is: that one is an edit', async () => {
    const { one, other, now } = await aged()
    await one.disk.typed(`${one.root}/Note 1.md`, words('Note 1.md'))
    await one.disk.typed(`${one.root}/Note 2.md`, 'pulled from elsewhere\n')
    await one.pass()
    await other.pass()
    expect(other.files()).toEqual({
      ...now,
      'Note 1.md': words('Note 1.md'),
      'Note 2.md': 'pulled from elsewhere\n',
    })
  })
  test('has a note deleted in Orden while the drive was away stay deleted', async () => {
    const { one, other, old, now, local } = await aged()
    one.mount({ id: null, files: new Map(), folders: new Set() })
    await one.engine().removed(`${one.root}/Same.md`)
    one.mount(old)
    await one.pass()
    await one.pass()
    await other.pass()
    const left = Object.fromEntries(Object.entries(now).filter(([name]) => name !== 'Same.md'))
    expect(other.files()).toEqual(left)
    expect(local()).toEqual(left)
  })
  test('has a note that is open keep its newer words in the account and the editor', async () => {
    const { one, other, old, now } = await aged()
    const doc = await one.engine().hold('n0')
    one.mount(old)
    await one.pass()
    expect(doc?.text()).toBe(now['Note 1.md'])
    await one.engine().letGo('n0')
    await one.pass()
    await other.pass()
    expect(other.files()).toEqual(now)
    expect(one.engine().core.held.size).toBe(0)
  })
  test('has a file it could not read at first judged once it can, also after a restart', async () => {
    for (const again of [false, true]) {
      const { one, other, old, now, local } = await aged()
      one.mount(old)
      const look = one.disk.look.bind(one.disk)
      one.disk.look = (path) =>
        path.endsWith('Note 1.md') ? Promise.resolve({ kind: 'unread' as const, token: 'x' }) : look(path)
      await one.pass()
      expect(one.space().at('Note 1.md')?.written_hash).toBe('')
      one.disk.look = look
      if (again) await one.restart()
      await one.engine().foreign(`${one.root}/Note 1.md`)
      await one.pass()
      await other.pass()
      expect(other.files()).toEqual(now)
      expect(local()).toEqual(now)
    }
  })
  test('that is still being copied in as it is taken on loses no newer words, whenever the rest comes', async () => {
    let after = 1
    for (; after < 200; after += 1) {
      const { one, other, old, now } = await aged()
      one.mount({ ...old, files: new Map([...old.files].filter(([path]) => path.endsWith('Same.md'))) })
      at.after = after
      at.run = () => {
        for (const [path, text] of old.files) if (!one.disk.files.has(path)) one.disk.files.set(path, text)
      }
      await one.pass()
      const done = at.after > 0
      at.run = null
      if (done) break
      await one.pass()
      await other.pass()
      expect(Object.values(other.files()), `the rest at ${String(after)}`).toEqual(
        expect.arrayContaining(Object.values(now)),
      )
    }
    expect(after).toBeGreaterThan(20)
    expect(after).toBeLessThan(200)
  })
  test.each(['mine', 'theirs', 'both'] as const)(
    'that comes while words of another copy are asked about does not win by the answer %s',
    async (answer) => {
      const { one, other, old, now, local } = await aged()
      const mine = 'typed in the copy\n'
      one.mount({ ...old, files: new Map(old.files).set(`${one.root}/Note 2.md`, mine) })
      await one.pass()
      expect([...one.engine().core.held.keys()]).toEqual(['n1'])
      one.mount({ ...old, id: 'copy 2' })
      await one.pass()
      await one.engine().held.answer('n1', answer)
      await one.pass()
      await other.pass()
      const copy = answer === 'both' ? { 'Note 2 (here).md': mine } : {}
      expect(other.files()).toEqual({ ...now, ...copy, 'Note 2.md': answer === 'mine' ? mine : now['Note 2.md'] })
      await one.pass()
      expect(local()).toEqual(other.files())
      expect(one.engine().core.held.size).toBe(0)
    },
  )
  test('has a new note in it that only looks like another one stay a note of its own', async () => {
    const { one, other, now, local } = await aged()
    for (const [name, text] of [
      ['Deleted.md', ''],
      ['Meeting.md', '# Meeting\n'],
      ['Idea.md', ''],
    ] as const) {
      await one.disk.typed(`${one.root}/${name}`, text)
    }
    await one.pass()
    await other.pass()
    await other.remove('Deleted.md')
    await other.remove('Meeting.md')
    await other.pass()
    await one.pass()
    const next: Drive = { id: 'new', files: new Map(one.disk.files), folders: new Set(one.disk.folders) }
    next.files.delete(`${one.root}/Idea.md`)
    next.files.set(`${one.root}/Buy milk.md`, '')
    next.files.set(`${one.root}/Monday.md`, '# Meeting\n')
    next.files.set(`${one.root}/Kept/B.md`, words('Dir/B.md'))
    next.files.set(`${one.root}/Trip/Deleted.md`, '')
    next.folders.add(`${one.root}/Trip`)
    one.mount(next)
    await one.pass()
    await one.pass()
    await other.pass()
    const own = { 'Buy milk.md': '', 'Monday.md': '# Meeting\n', 'Kept/B.md': words('Dir/B.md'), 'Trip/Deleted.md': '' }
    expect(other.files()).toEqual({ ...now, 'Idea.md': '', ...own })
    expect(local()).toEqual(other.files())
  })
  test('is judged later when the account does not answer, and nothing is asked or sent until then', async () => {
    const { one, other, old, now, local } = await aged()
    one.here.world.said = () => Promise.resolve(null)
    one.mount(old)
    await one.pass()
    await one.restart()
    await one.pass()
    await other.pass()
    expect(one.engine().core.held.size).toBe(0)
    expect(other.files()).toMatchObject(now)
    const notes = [...one.space().entries.values()].map((entry) => ({
      id: entry.id,
      path: entry.local_path,
      version: 2,
      hash: 'of the account',
      seq: 1,
      deleted: false,
    }))
    for (const listings of [null, new Map([[one.space().id, { cursor: 9, notes }]])]) {
      const mirror = (await mirrorsFrom(one.engine().core, listings))[one.root]
      const known = Object.entries(mirror?.notes ?? {})
      expect(known.length, 'the notes the old sync is told of').toBeGreaterThan(0)
      for (const [path, { hash }] of known) {
        expect(await one.here.world.digest(local()[path] ?? ''), path).toBe(hash)
      }
    }
    one.here.world.said = (copies) => Promise.resolve(new Set(copies.map(({ id }) => id)))
    await one.pass()
    await one.pass()
    expect(one.engine().core.held.size).toBe(0)
    expect(local()).toEqual({ ...now, 'Note 4.md': words('Note 4.md') })
  })
  test('has an older PDF in it asked about and not sent', async () => {
    const one = await world()
    const { disk, here } = one
    const path = `${one.root}/Paper.pdf`
    const sent: string[] = []
    const bytesOf = (text: string) => new TextEncoder().encode(text)
    here.world.blobs = {
      read: (from) => disk.readBytes(from),
      write: (to, bytes) => disk.writeBytes(to, bytes),
      size: async (from) => (await disk.readBytes(from))?.byteLength ?? null,
      hash: (bytes) => Promise.resolve(new TextDecoder().decode(bytes)),
      up: () => Promise.resolve(true),
      down: () => Promise.resolve(null),
      replace: (_space, _id, hash) => {
        sent.push(hash)
        return Promise.resolve({ ok: true, seq: 100 })
      },
    }
    expect(await firstPass(one.engine().core, one.space(), null)).toBe(true)
    disk.bytes.set(path, bytesOf('%PDF old'))
    await one.pass()
    const old: Drive = { id: 'copy', files: new Map(disk.files), folders: new Set() }
    disk.bytes.set(path, bytesOf('%PDF with notes'))
    await one.engine().foreign(path)
    await one.pass()
    expect(sent).toEqual(['%PDF with notes'])
    one.mount(old)
    disk.bytes.set(path, bytesOf('%PDF old'))
    await one.pass()
    expect(sent).toEqual(['%PDF with notes'])
    expect([...one.engine().core.held.keys()]).toEqual([one.space().at('Paper.pdf')?.id])
  })
  test('is told by the first pass after an update as well', async () => {
    const held = [...NAMES, 'Unread.md']
    const one = await world(held)
    const edited = 'edited since\n'
    const said = saidIn(one.account)
    const other = await elsewhere(one.account)
    one.here.world.said = said
    await other.edit('Note 1.md', edited)
    await other.edit('Note 2.md', edited)
    await other.edit('Unread.md', edited)
    await other.move('Note 3.md', 'Renamed.md')
    await other.pass()
    const hash = (text: string) => one.here.world.digest(text)
    const notes = {
      'Note 1.md': { id: 'n0', version: 2, hash: await hash(edited) },
      'Note 2.md': { id: 'n1', version: 2, hash: await hash(edited) },
      'Renamed.md': { id: 'n2', version: 2, hash: await hash(words('Note 3.md')) },
      'Note 4.md': { id: 'n3', version: 1, hash: await hash(words('Note 4.md')) },
      'Unread.md': { id: 'n4', version: 2, hash: await hash(edited) },
    }
    const files = new Map(held.map((name) => [`${one.root}/${name}`, words(name)]))
    files.set(`${one.root}/Note 2.md`, 'typed in the copy\n')
    one.mount({ id: 'copy', files, folders: new Set() })
    const first = () => firstPass(one.engine().core, one.space(), { cursor: 100, notes, rootId: 'drive' })
    one.here.world.said = () => Promise.resolve(null)
    expect(await first(), 'not before the account answers').toBe(false)
    one.here.world.said = said
    const look = one.disk.look.bind(one.disk)
    one.disk.look = (path) =>
      path.endsWith('Unread.md') ? Promise.resolve({ kind: 'unread' as const, token: 'x' }) : look(path)
    expect(await first()).toBe(true)
    one.disk.look = look
    await one.pass()
    await one.pass()
    await other.pass()
    const now = {
      'Note 1.md': edited,
      'Unread.md': edited,
      'Note 2.md': edited,
      'Renamed.md': words('Note 3.md'),
      'Note 4.md': words('Note 4.md'),
    }
    expect(other.files()).toEqual(now)
    expect(one.files()).toEqual(Object.keys(now).sort())
    expect(one.disk.files.get(`${one.root}/Note 1.md`)).toBe(edited)
    expect([...one.engine().core.held.keys()]).toEqual(['n1'])
  })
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
