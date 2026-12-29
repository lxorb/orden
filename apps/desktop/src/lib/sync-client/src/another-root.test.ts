import '../../sync-ports'
import { describe, expect, test, vi } from 'vitest'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { providePort } from '@orden/contracts'
import { CHOSEN_ROOT, rootIdentity } from '../../platform/src/api'
import { keptOf, noneKept, removes } from '../test/early-acts'
import { firstPass, freshDevice, leftFrom, restarted, saidIn, type LeftKnown } from '../test/sim-device'
import { hearing } from '../test/hearing'

interface Drive {
  id: string | null
  files: Map<string, string>
  folders: Set<string>
}
const at = vi.hoisted(() => ({
  id: null as string | null,
  stick: null as string | null,
  list: (): unknown[] => [],
  listing: null as (() => void) | null,
}))
providePort('backend.web', {
  invoke: <T>(command: string, { path }: { path?: string } = {}) =>
    command === 'root_identity'
      ? Promise.resolve((path?.endsWith('/Stick') ? (at.stick ?? 'mount point') : at.id) as T)
      : Promise.reject(new Error(`${command} is not here`)),
})
const listedNow = () => {
  const listed = at.list()
  const during = at.listing
  at.listing = null
  during?.()
  return listed
}
vi.mock('../../crate/src/api', () => ({
  scanSpace: () => Promise.resolve(listedNow()),
}))
const words = (name: string) => `words of ${name}\n`
const nameOf = (at: number) => `Note ${String(at).padStart(2, '0')}.md`
const NAMES = Array.from({ length: 14 }, (_, at) => nameOf(at))
async function space(names: readonly string[]) {
  const seeded = names.map((name, at) => ({ id: `n${String(at)}`, name, text: words(name) }))
  const account = new ReferenceAccount(new Clock(), seeded)
  const here = await freshDevice(account, 'here')
  const { engine, disk } = here
  const { core } = engine
  const { root } = here.space().row
  const driveOf = (id: string | null, held: readonly string[] = [], folders: readonly string[] = []): Drive => ({
    id,
    files: new Map(held.map((name) => [`${root}/${name}`, words(name)])),
    folders: new Set(folders.map((name) => `${root}/${name}`)),
  })
  let drive = driveOf('drive')
  const keep = () => {
    drive.files = new Map(disk.files)
    drive.folders = new Set(disk.folders)
  }
  const mount = (next: Drive) => {
    keep()
    drive = next
    disk.files.clear()
    disk.folders.clear()
    disk.folders.add(root)
    for (const [path, text] of next.files) disk.files.set(path, text)
    for (const path of next.folders) disk.folders.add(path)
    at.id = next.id
  }
  at.id = 'drive'
  at.stick = null
  at.listing = null
  at.list = () => [
    ...[...disk.folders]
      .filter((path) => path !== root)
      .map((path) => ({
        path,
        dir: true,
        size: 0,
        mtime: 0,
        id: null,
        ...(path.endsWith('/Stick') && at.stick !== null ? { drive: at.stick } : {}),
      })),
    ...[...disk.files.keys()].map((path) => ({ path, dir: false, size: 0, mtime: 0, id: null })),
  ]
  here.world.drives = true
  here.world.rootIdentity = rootIdentity
  const { say, look } = await hearing({ engine })
  const pass = async () => {
    await say({ scan: true })
    for (let round = 0; round < 3; round += 1) await engine.pass('sim')
  }
  const live = async () =>
    (await account.view()).entries
      .filter((one) => one.kind !== 'folder')
      .map((one) => one.name)
      .sort()
  return { say, account, here, engine, core, disk, root, driveOf, mount, pass, look, names: live, first: () => drive }
}
async function started(names: readonly string[]) {
  const made = await space(names)
  expect(await firstPass(made.core, made.here.space(), null)).toBe(true)
  await made.pass()
  expect([...made.disk.files.keys()].sort()).toEqual(names.map((name) => `${made.root}/${name}`))
  return { ...made, drive: made.first() }
}
describe('a root that is not the one its files were last seen in', () => {
  test('that is empty, holds only empty folders, a stranger’s files or nothing at all has nothing deleted or written', async () => {
    const { here, disk, driveOf, mount, pass, names, drive, root } = await started(NAMES)
    for (const other of [
      driveOf('mount point'),
      driveOf('mount point', [], ['Work']),
      driveOf('another drive', ['Their.md']),
      driveOf(null),
    ]) {
      mount(other)
      const held = [...disk.files.keys()]
      await pass()
      await pass()
      expect(await names()).toEqual(NAMES)
      expect([...disk.files.keys()]).toEqual(held)
      expect(here.space().rootId).toBe('drive')
    }
    mount(drive)
    await disk.remove(`${root}/${nameOf(3)}`)
    await pass()
    expect(await names()).toEqual(NAMES.filter((name) => name !== nameOf(3)))
    expect(disk.files.size).toBe(NAMES.length - 1)
  })
  test('that holds one of them gets the others back, and has a few deletes sent from then on, but not ten or all at once', async () => {
    const { disk, driveOf, mount, pass, names, root } = await started(NAMES)
    mount(driveOf('copy', [nameOf(1)]))
    await pass()
    expect(await names()).toEqual(NAMES)
    expect([...disk.files.keys()].sort()).toEqual(NAMES.map((name) => `${root}/${name}`))
    await disk.remove(`${root}/${nameOf(1)}`)
    await pass()
    const left = NAMES.filter((name) => name !== nameOf(1))
    expect(await names()).toEqual(left)
    for (const lost of [left.slice(0, 10), left]) {
      for (const name of lost) await disk.remove(`${root}/${name}`)
      await pass()
      expect(await names()).toEqual(left)
      expect([...disk.files.keys()].sort()).toEqual(left.map((name) => `${root}/${name}`))
    }
    for (const name of left.slice(0, 9)) await disk.remove(`${root}/${name}`)
    await pass()
    expect(await names()).toEqual(left.slice(9))
  })
  test('says which came back, and names those not changed since to be deleted everywhere, though a pass broke off', async () => {
    const { here, engine, disk, pass, say, names, root } = await started(NAMES)
    const told: number[] = []
    let unchanged = () => Promise.resolve<string[]>([])
    engine.on('returned', (event) => {
      told.push(event.files.size)
      unchanged = () => event.unchanged(event.files)
    })
    const lost = NAMES.slice(0, 12).map((name) => `${root}/${name}`)
    const changed = async (name: string, text: string) => {
      const path = `${root}/${name}`
      await disk.typed(path, text)
      await say({ changes: [{ kind: 'modified', path, dir: false, size: text.length, mtime: 5, id: null }] })
    }
    for (const path of lost) disk.files.delete(path)
    await changed(nameOf(13), 'waits to be sent\n')
    const { account } = here.world
    const asked = account.ask.bind(account)
    const line = vi
      .spyOn(account, 'ask')
      .mockImplementation((route, body, space) =>
        route === 'feed' ? asked(route, body, space) : Promise.reject(new Error('the line is dead')),
      )
    await say({ scan: true })
    await expect(engine.pass('sim')).rejects.toThrow('the line is dead')
    expect(told).toEqual([])
    await changed(nameOf(2), 'written before it was said\n')
    line.mockRestore()
    await pass()
    expect(told).toEqual([lost.length])
    expect([...disk.files.keys()]).toEqual(expect.arrayContaining(lost))
    await disk.typed(`${root}/${nameOf(1)}`, 'written since\n')
    const going = await unchanged()
    expect(going).toEqual(lost.filter((_, at) => at !== 1 && at !== 2))
    for (const path of going) await engine.removing(path, () => disk.remove(path))
    await pass()
    expect(await names()).toEqual(NAMES.filter((_, at) => at === 1 || at === 2 || at > 11))
  })
  test('is told for a drive mounted inside the space too: away it has nothing deleted or written, back it has its deletes sent', async () => {
    const { disk, engine, pass, names, root } = await started(['Stays.md'])
    at.stick = 'stick'
    disk.folders.add(`${root}/Stick`)
    const held = ['A.md', 'B.md', 'C.md'].map((name) => `${root}/Stick/${name}`)
    for (const path of held) {
      await disk.typed(path, words(path))
      await engine.created(path, false, words(path))
    }
    await pass()
    at.stick = null
    for (const path of held) disk.files.delete(path)
    await pass()
    await pass()
    expect(await names()).toEqual(['A.md', 'B.md', 'C.md', 'Stays.md'])
    expect([...disk.files.keys()]).toEqual([`${root}/Stays.md`])
    at.stick = 'stick'
    for (const path of held.slice(1)) await disk.typed(path, words(path))
    await pass()
    expect(await names()).toEqual(['B.md', 'C.md', 'Stays.md'])
  })
  test('that cannot be told from another gives back what was deleted outside, and sends what a person deleted', async () => {
    const { here, engine, disk, driveOf, mount, pass, names, drive, root } = await started(NAMES)
    mount(driveOf('', NAMES.slice(1)))
    await pass()
    expect(here.space().rootId, 'a failed question is no new identity').toBe('drive')
    mount(drive)
    Object.assign(here.space(), { rootId: null })
    mount(driveOf('', NAMES.slice(1)))
    await pass()
    await pass()
    expect(await names()).toEqual(NAMES)
    expect(disk.files.size).toBe(NAMES.length)
    const path = `${root}/${nameOf(2)}`
    await engine.removing(path, () => disk.remove(path))
    await pass()
    await pass()
    expect(await names()).toEqual(NAMES.filter((name) => name !== nameOf(2)))
    expect(disk.files.has(path)).toBe(false)
  })
  test('that came while the space was listed ends the scan', async () => {
    const { disk, driveOf, mount, pass, names, drive, root } = await started(NAMES)
    await disk.remove(`${root}/${nameOf(0)}`)
    at.listing = () => mount(driveOf('mount point'))
    await pass()
    expect(await names()).toEqual(NAMES)
    mount(drive)
    await pass()
    expect(await names()).toHaveLength(NAMES.length - 1)
  })
  test('is any root where none is known yet, as after an update: what is missing comes back once', async () => {
    const { here, disk, driveOf, mount, pass, names, drive, root } = await started(NAMES.slice(0, 8))
    Object.assign(here.space(), { rootId: null })
    mount(driveOf('mount point', ['Their.md'], ['Work']))
    await pass()
    expect(disk.files.size).toBe(1)
    expect(here.space().rootId).toBe(null)
    mount(drive)
    for (const name of NAMES.slice(1, 8)) await disk.remove(`${root}/${name}`)
    await pass()
    expect(await names()).toEqual(NAMES.slice(0, 8))
    expect(disk.files.size).toBe(8)
  })
})
describe('a space whose folder is not there (lxorb/orden-issues#2218)', () => {
  const gone = async (names: readonly string[]) => {
    const made = await started(names)
    const { core, disk, engine, here, look, mount, driveOf, pass, root } = made
    const heard: boolean[] = []
    engine.on('folder', (event) => heard.push(event.gone))
    const without = async () => {
      mount(driveOf(null))
      disk.folders.delete(root)
      await pass()
    }
    const choose = async (held: Readonly<Record<string, string>>, id = 'chosen') => {
      mount(driveOf(id))
      for (const [name, text] of Object.entries(held)) disk.files.set(`${root}/${name}`, text)
      core.rootSeen(here.space(), { rootId: CHOSEN_ROOT, left: undefined })
      look(root)
      await pass()
      await pass()
    }
    return { ...made, heard, without, choose }
  }
  test('is said once, and no more once the folder is back; one that only cannot be read is not', async () => {
    const { heard, here, driveOf, drive, mount, pass, without, names } = await gone(NAMES)
    mount(driveOf(null))
    await pass()
    expect(heard).toEqual([])
    mount(drive)
    await without()
    await pass()
    expect(heard).toEqual([true])
    mount(drive)
    await pass()
    expect(heard).toEqual([true, false])
    mount(driveOf('another drive', ['Their.md']))
    await pass()
    expect([heard, here.space().folderGone]).toEqual([[true, false, true], true])
    expect(await names()).toEqual(NAMES)
  })
  test('is said before its first pass too, and no more once the folder is there', async () => {
    const { driveOf, disk, engine, here, mount, root } = await space(NAMES)
    mount(driveOf(null))
    disk.folders.delete(root)
    await engine.rooted(here.space())
    expect(here.space().folderGone).toBe(true)
    mount(driveOf('drive'))
    await engine.rooted(here.space())
    expect(here.space().folderGone).toBe(false)
  })
  test('is brought down whole into an empty folder that is chosen', async () => {
    const { choose, disk, names, root, without, heard } = await gone(NAMES)
    await without()
    await choose({})
    expect(await names()).toEqual(NAMES)
    expect([...disk.files.keys()].sort()).toEqual(NAMES.map((name) => `${root}/${name}`))
    expect(heard).toEqual([true, false])
  })
  test('takes a wrong folder that is chosen as notes more, and none of its own as deleted', async () => {
    const { choose, disk, names, root, without } = await gone(NAMES)
    await without()
    await choose({ 'Their.md': 'theirs\n', [nameOf(1)]: words(nameOf(1)) })
    expect(await names()).toEqual([...NAMES, 'Their.md'])
    expect([...disk.files.keys()].sort()).toEqual([...NAMES, 'Their.md'].map((name) => `${root}/${name}`))
  })
  test('keeps both when a note of the chosen folder says something else', async () => {
    const { account, choose, core, disk, here, names, root, without } = await gone(NAMES.slice(0, 3))
    here.world.said = saidIn(account)
    await without()
    await choose({ [nameOf(0)]: 'something else\n', [nameOf(1)]: words(nameOf(1)) })
    expect(await names()).toEqual(NAMES.slice(0, 3))
    expect(disk.files.get(`${root}/${nameOf(0)}`)).toBe('something else\n')
    expect((await account.view()).texts.n0).toBe(words(nameOf(0)))
    expect([...core.held.keys()]).toEqual(['n0'])
  })
})
test('a space that was empty at its first pass has the deletes of what came later sent', async () => {
  const { here, disk, engine, pass, names, root } = await started([])
  expect(here.space().rootId).toBe('drive')
  await disk.typed(`${root}/New.md`, 'new\n')
  await engine.created(`${root}/New.md`, false, 'new\n')
  await pass()
  expect(await names()).toEqual(['New.md'])
  disk.files.clear()
  await pass()
  expect(await names()).toEqual([])
})
describe('a first pass over what v1 knew', () => {
  async function moving(names: readonly string[], v1: Partial<LeftKnown> = {}) {
    const made = await space(names)
    const { core } = made
    const notes: Record<string, LeftKnown['notes'][string]> = {}
    for (const [index, name] of names.entries()) {
      notes[name] = { id: `n${String(index)}`, version: 1, hash: await core.world.digest(words(name)) }
    }
    await noneKept(made.here)
    const known = { cursor: 100, notes, ...v1 }
    const run = () => firstPass(core, made.here.space(), known, new Map(), keptOf(made.here))
    return { ...made, notes, run }
  }
  test('reads no feed while the root is not the one v1 saw, empty only where v1 told which it saw', async () => {
    for (const rootId of ['drive', undefined]) {
      const { here, driveOf, mount, run, names, pass } = await moving(NAMES, rootId ? { rootId } : {})
      const empty = rootId ? [driveOf('mount point'), driveOf('')] : []
      for (const other of [driveOf('mount point', ['Their.md'], ['Work']), ...empty]) {
        mount(other)
        here.routes.length = 0
        expect(await run()).toBe(rootId ? false : 'stranger')
        expect(here.routes).toEqual([])
        expect(here.space().rootId).toBe(null)
      }
      mount(driveOf('drive', NAMES.slice(1)))
      expect(await run()).toBe(true)
      await pass()
      expect(await names(), String(rootId)).toEqual(rootId ? NAMES.slice(1) : NAMES)
      expect(here.space().rootId).toBe('drive')
    }
  })
  test('sends what a person deleted under v1 or before the pass, and nothing else that is missing', async () => {
    const all = ['A.md', 'B.md', 'Kept.md', 'Stays.md']
    const { here, driveOf, mount, run, names, pass, notes } = await moving(all)
    mount(driveOf('copy', ['B.md', 'Kept.md', 'Other.md']))
    const { 'A.md': first } = notes
    if (first) notes['A.md'] = { ...first, removed: true }
    await removes(here, 'B.md')
    expect(await run()).toBe(true)
    await pass()
    expect(await names()).toEqual(['Kept.md', 'Other.md', 'Stays.md'])
  })
})
test('the root seen at the first pass is still known after a restart, and in the record a sign-out leaves', async () => {
  const { here, engine, core, root } = await space(NAMES)
  expect(await firstPass(core, here.space(), null)).toBe(true)
  expect((await leftFrom(core))[root]?.rootId).toBe('drive')
  const again = await restarted(here, engine)
  expect([...again.core.spaces.values()].map((one) => one.rootId)).toEqual(['drive'])
})
test('a folder a person deleted before the first pass goes with its notes, whatever else the root holds', async () => {
  const account = new ReferenceAccount(new Clock(), [])
  const other = await freshDevice(account, 'other')
  expect(await firstPass(other.engine.core, other.space(), null)).toBe(true)
  const { root: theirs } = other.space().row
  for (const name of ['Trip/A.md', 'Trip/B.md', 'Stays.md']) {
    await other.disk.typed(`${theirs}/${name}`, words(name))
    await other.engine.created(`${theirs}/${name}`, false, words(name))
  }
  for (let round = 0; round < 3; round += 1) await other.engine.pass('sim')
  const here = await freshDevice(account, 'here', { 'Other.md': words('Other.md') })
  await noneKept(here)
  await removes(here, 'Trip', () => Promise.resolve())
  const notes: Record<string, LeftKnown['notes'][string]> = {}
  for (const { id, kind, name } of (await account.view()).entries) {
    if (kind === 'folder' || name === 'Stays.md') continue
    const hash = await here.engine.core.world.digest(words(`Trip/${name}`))
    notes[`Trip/${name}`] = { id, version: 1, hash }
  }
  const v1 = { cursor: 100, notes }
  expect(await firstPass(here.engine.core, here.space(), v1, new Map(), keptOf(here))).toBe(true)
  for (let round = 0; round < 3; round += 1) await here.engine.pass('sim')
  expect((await account.view()).entries.map((one) => one.name).sort()).toEqual(['Other.md', 'Stays.md'])
})
describe('whatever happens to the root', () => {
  const chance = (seed: number) => {
    let state = seed
    return (below: number) => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
      return (state >> 8) % below
    }
  }
  test.each(Array.from({ length: 24 }, (_, seed) => seed + 1))(
    'no note goes that nobody deleted, and one deleted in the known root does (run %i)',
    async (seed) => {
      const pick = chance(seed)
      const all = NAMES.slice(0, 1 + pick(14))
      const { here, engine, disk, driveOf, mount, pass, names, drive, root } = await started(all)
      const expected = new Set(all)
      let made = 0
      const roots: (() => Drive)[] = [
        () => drive,
        () => drive,
        () => driveOf('mount point'),
        () => driveOf('mount point', [], ['Work']),
        () => driveOf('another drive', ['Their.md']),
        () => driveOf(`copy ${String(made++)}`, [...expected].slice(0, pick(expected.size + 1))),
        () => driveOf(''),
        () => driveOf(null),
      ]
      for (let step = 0; step < 14; step += 1) {
        const next = roots[pick(roots.length)]?.() ?? drive
        const path = [...disk.files.keys()].find((one) => !one.endsWith('Their.md'))
        const name = path?.slice(root.length + 1) ?? ''
        const known = at.id !== null && at.id !== '' && here.space().rootId === at.id && !!here.space().knownAt(name)
        switch (pick(4)) {
          case 0:
            mount(next)
            break
          case 1:
            at.listing = () => mount(next)
            break
          case 2:
            if (!path) break
            await disk.remove(path)
            if (known) {
              await pass()
              expected.delete(name)
              expect(await names()).not.toContain(name)
            }
            break
          default:
            if (!path || !known) break
            await engine.removing(path, () => disk.remove(path))
            expected.delete(name)
            await pass()
            expect(await names()).not.toContain(name)
        }
        await pass()
        expect(await names()).toEqual(expect.arrayContaining([...expected]))
      }
    },
  )
})
