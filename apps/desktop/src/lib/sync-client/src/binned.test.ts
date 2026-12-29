import { describe, expect, test, vi } from 'vitest'
import { ChangedSince } from '@orden/contracts'
import { frame } from '@orden/sync-core'
import { Clock, ReferenceAccount, type Route, SEEDED } from '@orden/sync-core/sim'
import { TEXT } from '@orden/rooms'
import { type FreshDevice, freshDevice, restarted } from '../test/sim-device'
import { HERE } from './docs'
import { Engine } from './engine'
import { firstPass } from './migrate'
import { folderOf, nameOf } from './places'

async function two() {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const network = { on: true, pull: true, feed: true }
  const here = await freshDevice(account, 'here', {}, (route) =>
    network.on && (network.pull || route !== 'pull') && (network.feed || route !== 'feed') ? undefined : null,
  )
  const there = await freshDevice(account, 'there')
  for (const one of [here, there]) {
    expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await one.engine.pass('sim')
  }
  return { account, network, here, there }
}
const full = (device: FreshDevice, path: string) => `${device.space().row.root}/${path}`
async function move(device: FreshDevice, from: string, to: string) {
  const [was, now] = [full(device, from), full(device, to)]
  await device.engine.moving(was, now, () => device.disk.move(was, now))
}
async function write(device: FreshDevice, path: string, words: string) {
  const at = full(device, path)
  await device.disk.typed(at, `${(await device.disk.read(at)) ?? ''}\n${words}\n`)
  await device.engine.foreign(at)
}
const bin = (device: FreshDevice, path: string) => binned(device, path, path)
async function binned(device: FreshDevice, path: string, back: string) {
  const at = full(device, path)
  const inside = (one: string) => one === at || one.startsWith(`${at}/`)
  const files = [...device.disk.files].filter(([one]) => inside(one))
  await device.engine.removing(at, async () => {
    await device.disk.remove(at)
    return back
  })
  return async (beside: string) => {
    const to = full(device, (await device.disk.exists(at)) ? beside : path)
    for (const [one, text] of files) await device.disk.typed(`${to}${one.slice(at.length)}`, text)
    expect(await device.engine.restored(to, back)).toBe(true)
  }
}
async function passes(...devices: FreshDevice[]) {
  for (let round = 0; round < 4; round += 1) for (const one of devices) await one.engine.pass('sim')
}
test.each<[string, (here: FreshDevice) => Promise<unknown>]>([
  ['deleted', (here) => bin(here, 'Plan.md')],
  ['renamed', (here) => move(here, 'Plan.md', 'Mine.md')],
])(
  'a note %s here just as sync gives it another name is told as changed, and stays (lxorb/orden-issues#3068)',
  async (_, acts) => {
    const { here, there } = await two()
    await move(there, 'Plan.md', 'Later.md')
    await passes(there)
    vi.spyOn(here.engine.core, 'ended').mockImplementationOnce(() => passes(here))
    await expect(acts(here)).rejects.toThrow(ChangedSince)
    expect([...here.disk.files.keys()].map(nameOf).sort()).toEqual(['Ideas.md', 'Later.md'])
  },
)
describe('words the account does not have yet, deleted and restored (lxorb/orden-issues#2029)', () => {
  const cases = [false, true].flatMap((folder) =>
    [false, true].flatMap((edited) =>
      (['offline', 'sent', 'twice'] as const).map((how) => [folder ? 'folder' : 'note', edited, how] as const),
    ),
  )
  test.each(cases)('a %s, written elsewhere too: %s, the delete %s', async (kind, edited, how) => {
    const { account, network, here, there } = await two()
    const [top, beside, note] =
      kind === 'folder' ? ['Work', 'Work 2', 'Work/Plan.md'] : ['Plan.md', 'Plan 2.md', 'Plan.md']
    if (kind === 'folder') {
      await here.disk.mkdir(full(here, 'Work'))
      await here.engine.created(full(here, 'Work'), true)
      await move(here, 'Plan.md', note)
      await passes(here, there)
    }
    if (edited) await write(there, note, 'mk88z from there')
    await passes(there)
    network.on = false
    await write(here, note, 'mk77z not sent')
    let restore = await bin(here, top)
    if (how === 'twice') {
      await restore(beside)
      restore = await bin(here, top)
    }
    if (how === 'sent') {
      network.on = true
      await passes(here)
    }
    await restore(beside)
    network.on = true
    await passes(here, there)
    const view = await account.view()
    expect(view.entries.map((one) => one.name).sort()).toEqual(
      ['Ideas.md', 'Plan.md', ...(kind === 'folder' ? ['Work'] : [])].sort(),
    )
    const words = await here.disk.read(full(here, note))
    expect(words).toContain('mk77z')
    if (edited) expect(words).toContain('mk88z')
    expect(view.texts.n1).toBe(words)
    expect(await there.disk.read(full(there, note))).toBe(words)
    expect([...here.disk.files.keys()].filter((path) => path.endsWith('.md'))).toHaveLength(2)
    expect(here.engine.core.binned.size).toBe(0)
  })
  test('a note deleted again while its words are read back is only among the deleted ones, after a restart too (lxorb/orden-issues#3283)', async () => {
    const { here } = await two()
    const { core } = here.engine
    await write(here, 'Plan.md', 'mk77z not sent')
    await bin(here, 'Plan.md')
    await core.use(async () => {
      core.unbin('n1')
      const reads = core.doc('n1')
      core.bin('n1')
      expect(await reads).toBeNull()
      expect([core.binned.has('n1'), core.hasDoc('n1')]).toEqual([true, false])
    }, here.space())
    await core.commit()
    const again = (await restarted(here, here.engine)).core
    expect([again.binned.has('n1'), again.hasDoc('n1')]).toEqual([true, false])
    again.unbin('n1')
    await again.use(async () => expect((await again.doc('n1'))?.text()).toContain('mk77z'))
  })
  test('a note kept both as open and as deleted by an earlier version still takes the words of others (lxorb/orden-issues#3283)', async () => {
    const { here, there } = await two()
    const { core } = here.engine
    core.owe('meta', 'binned:n1', () => ({ key: 'binned:n1', value: JSON.stringify(core.numbers.get('n1')) }))
    await core.commit()
    const engine = await restarted(here, here.engine)
    expect([engine.core.binned.has('n1'), engine.core.hasDoc('n1')]).toEqual([false, true])
    await write(there, 'Plan.md', 'mk99z from there')
    await passes(there, { ...here, engine })
    expect(await here.disk.read(full(here, 'Plan.md'))).toContain('mk99z')
  })
  test('a note that arrives while a restored file is read keeps the place to itself (lxorb/orden-issues#3291)', async () => {
    const { here, there } = await two()
    const restore = await bin(here, 'Plan.md')
    await passes(here, there)
    const words = String(SEEDED[0]?.text)
    await there.disk.typed(full(there, 'Plan.md'), words)
    await there.engine.created(full(there, 'Plan.md'), false, words)
    await passes(there)
    const look = here.disk.look.bind(here.disk)
    vi.spyOn(here.disk, 'look').mockImplementationOnce(async (path) => {
      const seen = await look(path)
      await here.engine.pass('sim')
      return seen
    })
    await expect(restore('Plan.md')).rejects.toThrow()
    await passes(here, there)
    const held = [...here.space().entries.values()].filter((one) => one.local_path === 'Plan.md')
    expect(held).toHaveLength(1)
    expect(held[0]?.id).not.toBe('n1')
    for (const one of [here, there]) expect(await one.disk.read(full(one, 'Plan.md'))).toBe(words)
  })
  test('a folder deleted just before a crash is one deletion after the start, not one for its note (lxorb/orden-issues#3299)', async () => {
    const { here, there } = await two()
    for (const name of ['Work', 'Later']) {
      await here.disk.mkdir(full(here, name))
      await here.engine.created(full(here, name), true)
    }
    await move(here, 'Plan.md', 'Work/Plan.md')
    await passes(here, there)
    await move(there, 'Work', 'Later/Work')
    await passes(there)
    await here.disk.remove(full(here, 'Work'))
    const known = [...here.space().entries.values()].sort((a, b) => b.local_path.length - a.local_path.length)
    await here.engine.missed(here.space(), known, known, [])
    await passes(here, there)
    for (const one of [here, there]) expect(await one.disk.read(full(one, 'Later/Work/Plan.md'))).not.toBeNull()
  })
  test('a restored file with words its note never had stays, though the note stands elsewhere now (lxorb/orden-issues#3296)', async () => {
    const { account, here, there } = await two()
    await write(there, 'Plan.md', 'mk11z')
    await move(there, 'Plan.md', 'Later.md')
    await passes(there)
    await here.disk.typed(full(here, 'Plan.md'), `${String(SEEDED[0]?.text)}mk22z\n`)
    const restore = await bin(here, 'Plan.md')
    await passes(here, there)
    expect(here.space().heldAt('Later.md')).not.toBeNull()
    await restore('Plan.md')
    await passes(here, there)
    expect(Object.values((await account.view()).texts).join()).toContain('mk22z')
    for (const one of [here, there]) {
      expect(await one.disk.read(full(one, 'Later.md'))).toContain('mk11z')
      expect(await one.disk.read(full(one, 'Plan.md'))).toContain('mk22z')
    }
  })
  test('a note that arrives while a restored copy at its place is being removed gets a file of its own (lxorb/orden-issues#3293)', async () => {
    const { here, there } = await two()
    await write(there, 'Plan.md', 'mk11z')
    await move(there, 'Plan.md', 'Later.md')
    await passes(there)
    const restore = await bin(here, 'Plan.md')
    await passes(here, there)
    const words = String(SEEDED[0]?.text)
    const [disk, space] = [here.disk, here.space()]
    const [remove, changing] = [disk.remove.bind(disk), space.changing.bind(space)]
    let stops: () => void = () => undefined
    const stopped = new Promise<void>((resolve) => (stops = resolve))
    let passed: Promise<unknown> | undefined
    vi.spyOn(space, 'changing').mockImplementation((path) => {
      const ends = changing(path)
      if (ends && passed) stops()
      return ends
    })
    vi.spyOn(disk, 'remove').mockImplementation(async (path, was) => {
      if (path === full(here, 'Plan.md') && !passed) {
        await there.disk.typed(full(there, 'Plan.md'), words)
        await there.engine.created(full(there, 'Plan.md'), false, words)
        await passes(there)
        passed = here.engine.pass('sim').finally(stops)
        await stopped
      }
      await remove(path, was)
    })
    await restore('Plan 2.md')
    await passed
    await passes(here, there)
    for (const one of [here, there]) {
      expect(await one.disk.read(full(one, 'Later.md'))).toContain('mk11z')
      expect(await one.disk.read(full(one, 'Plan.md'))).toBe(words)
    }
  })
  test.each(['mk77z', 'mk88z'])(
    'a note joined with one of its name from elsewhere leaves its words %s and nothing else when its folder is deleted and restored meanwhile (lxorb/orden-issues#3203)',
    async (words) => {
      const { account, network, here, there } = await two()
      await here.disk.mkdir(full(here, 'Work'))
      await here.engine.created(full(here, 'Work'), true)
      await passes(here, there)
      for (const [one, text] of [
        [there, 'mk77z\n'],
        [here, `${words}\n`],
      ] as const) {
        await one.disk.typed(full(one, 'Work/New.md'), text)
        await one.engine.created(full(one, 'Work/New.md'), false, text)
      }
      await passes(there)
      const asks = here.world.account.ask.bind(here.world.account)
      vi.spyOn(here.world.account, 'ask').mockImplementationOnce(async (...what) => {
        await bin(here, 'Work')
        return await asks(...what)
      })
      network.pull = false
      await here.engine.pass('sim')
      expect(await here.disk.exists(full(here, 'Work/New.md'))).toBe(false)
      network.pull = true
      await here.disk.typed(full(here, 'Work/New.md'), `${words}\n`)
      await here.engine.pass('sim')
      expect(await here.engine.restored(full(here, 'Work'), 'Work')).toBe(true)
      await passes(here, there)
      const { entries, texts } = await account.view()
      for (const one of ['mk77z', words]) expect(Object.values(texts).join()).toContain(one)
      expect([...here.space().entries.keys()].sort()).toEqual(entries.map((one) => one.id).sort())
      expect(here.engine.core.binned.size).toBe(0)
    },
  )
  test('a note moved out of a folder elsewhere keeps them when the folder is deleted here while its words are asked for (lxorb/orden-issues#3283)', async () => {
    const { account, here, there } = await two()
    for (const [folder, note] of [
      ['Old', 'Plan.md'],
      ['Work', 'Ideas.md'],
    ] as const) {
      await here.disk.mkdir(full(here, folder))
      await here.engine.created(full(here, folder), true)
      await move(here, note, `${folder}/${note}`)
    }
    await passes(here, there)
    await move(there, 'Old/Plan.md', 'Plan.md')
    await move(there, 'Work/Ideas.md', 'Ideas.md')
    await passes(there)
    await write(here, 'Old/Plan.md', 'mk77z not sent')
    await write(here, 'Work/Ideas.md', 'mk88z not sent')
    await bin(here, 'Old')
    let goes: () => void = () => undefined
    const asked = new Promise<void>((resolve) => (goes = resolve))
    const gone = here.engine.removing(full(here, 'Work'), async () => {
      await asked
      await here.disk.remove(full(here, 'Work'))
      return 'Work'
    })
    const { core } = here.engine
    const doc = core.doc.bind(core)
    vi.spyOn(core, 'doc').mockImplementation(async (id) => {
      if (id !== 'n1') return await doc(id)
      goes()
      await gone
      return await doc(id)
    })
    await passes(here, there)
    const texts = Object.values((await account.view()).texts).join()
    for (const words of ['mk77z', 'mk88z']) expect(texts).toContain(words)
    expect([...there.disk.files.values()].join()).toBe([...here.disk.files.values()].join())
    expect(core.binned.size).toBe(0)
  })
  test('a note moved out of a folder elsewhere keeps them however many things were deleted here since (lxorb/orden-issues#3302)', async () => {
    const { account, network, here, there } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    await move(here, 'Plan.md', 'Work/Plan.md')
    await passes(here, there)
    await move(there, 'Work/Plan.md', 'Plan.md')
    await passes(there)
    network.on = false
    await write(here, 'Work/Plan.md', 'mk77z not sent')
    await bin(here, 'Work')
    for (let one = 0; here.space().gone.has('Work'); one += 1) {
      await here.disk.mkdir(full(here, `Empty ${one}`))
      await here.engine.created(full(here, `Empty ${one}`), true)
      await bin(here, `Empty ${one}`)
    }
    network.on = true
    await passes(here, there)
    expect((await account.view()).texts.n1).toContain('mk77z')
  })
  test('a note put back and deleted again before anything is read stays deleted (lxorb/orden-issues#2573)', async () => {
    const { account, here, there } = await two()
    await write(there, 'Plan.md', 'mk88z from there')
    await passes(there, here)
    const restore = await bin(here, 'Plan.md')
    await restore('Plan 2.md')
    await bin(here, 'Plan.md')
    await passes(here, there)
    expect((await account.view()).entries.map((one) => one.name)).toEqual(['Ideas.md'])
  })
  test('a note deleted with newer words it never showed comes back with its folder while the account is still asked for those words (lxorb/orden-issues#2584)', async () => {
    const { account, network, here, there } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    await move(here, 'Plan.md', 'Work/Plan.md')
    await passes(here, there)
    const restore = await bin(here, 'Work')
    await write(there, 'Work/Plan.md', 'mk77z from there')
    await passes(there, here)
    await write(there, 'Work/Plan.md', 'mk88z from there')
    await passes(there)
    network.pull = false
    await here.engine.pass('sim')
    await bin(here, 'Work/Plan.md')
    await restore('Work')
    await here.engine.pass('sim')
    await here.disk.typed(full(here, 'New.md'), 'new')
    await here.engine.created(full(here, 'New.md'), false, 'new')
    expect(await here.disk.exists(full(here, 'Work/Plan.md'))).toBe(true)
    network.pull = true
    await passes(here, there)
    const { texts } = await account.view()
    expect(texts.n1).toContain('mk88z')
    for (const one of [here, there]) expect(await one.disk.read(full(one, 'Work/Plan.md'))).toBe(texts.n1)
  })
  test('a folder put back and deleted again note by note, before anything is read, goes whole (lxorb/orden-issues#2573)', async () => {
    const { account, here, there } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    for (const name of ['Plan.md', 'Ideas.md']) {
      await move(here, name, `Work/${name}`)
      await passes(here, there)
      await write(there, `Work/${name}`, 'mk88z from there')
      await passes(there, here)
    }
    const restore = await bin(here, 'Work')
    await here.engine.pass('sim')
    await restore('Work 2')
    await bin(here, 'Work/Plan.md')
    await bin(here, 'Work')
    await passes(here, there)
    expect((await account.view()).entries).toEqual([])
  })
  test('a folder with a note whose newer words were heard of but not read stays (lxorb/orden-issues#2573)', async () => {
    const { account, network, here, there } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    await passes(here, there)
    const put = here.disk.write.bind(here.disk)
    here.disk.write = (path, text, seen) =>
      path.endsWith('Trip.md') ? Promise.reject(new Error('no room')) : put(path, text, seen)
    await there.disk.typed(full(there, 'Work/Trip.md'), 'first words')
    await there.engine.created(full(there, 'Work/Trip.md'), false)
    await passes(there, here)
    await write(there, 'Work/Trip.md', 'mk88z from there')
    await passes(there)
    network.pull = false
    await here.engine.pass('sim')
    network.pull = true
    await bin(here, 'Work')
    await passes(here, there)
    expect((await account.view()).entries.map((one) => one.name)).toContain('Trip.md')
  })
  test('are let go of when the folder comes back without the note (lxorb/orden-issues#2615)', async () => {
    const { here } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    await move(here, 'Plan.md', 'Work/Plan.md')
    await here.engine.pass('sim')
    const at = full(here, 'Work')
    await here.engine.removing(at, async () => {
      await here.disk.remove(at)
      return 'back'
    })
    expect(here.engine.core.binned.size).toBe(1)
    await here.disk.mkdir(at)
    expect(await here.engine.restored(at, 'back')).toBe(true)
    expect(here.engine.core.binned.size).toBe(0)
  })
  test('leave a new note without words its own when it comes back after a pass (lxorb/orden-issues#2615)', async () => {
    const { here } = await two()
    await here.disk.typed(full(here, 'New.md'), '')
    await here.engine.created(full(here, 'New.md'), false)
    const restore = await bin(here, 'New.md')
    await here.engine.pass('sim')
    await restore('New 2.md')
    expect(here.engine.core.hasDoc(here.space().knownAt('New.md')?.id ?? '')).toBe(true)
    expect(here.engine.core.binned.size).toBe(0)
  })
  test('a note that stays deleted is not brought back by them', async () => {
    const { account, network, here, there } = await two()
    network.on = false
    await write(here, 'Plan.md', 'mk77z not sent')
    await bin(here, 'Plan.md')
    network.on = true
    await passes(here, there)
    expect((await account.view()).entries.map((one) => one.name)).toEqual(['Ideas.md'])
    expect(here.engine.core.hasPending('n1')).toBe(false)
  })
})
describe('a note the account never had, deleted before its last words were in the file (lxorb/orden-issues#2708)', () => {
  test.each(['Idea.md', 'Work/Idea.md'])('comes back with those words, at %s', async (path) => {
    const { account, network, here, there } = await two()
    network.on = false
    const [top] = path.split('/')
    if (top !== path) {
      await here.disk.mkdir(full(here, 'Work'))
      await here.engine.created(full(here, 'Work'), true)
    }
    await here.disk.typed(full(here, path), 'first')
    const id = (await here.engine.created(full(here, path), false, 'first')) ?? ''
    await here.engine.core.use(async () => {
      const doc = await here.engine.core.doc(id)
      doc?.write((live) => {
        live.transact(() => live.getText(TEXT).insert(5, ' and last'), HERE)
      })
    })
    const back = await bin(here, top ?? path)
    await here.engine.pass('sim')
    await back('')
    network.on = true
    await passes(here, there)
    expect((await account.view()).texts[id]).toBe('first and last')
    for (const one of [here, there]) expect(await one.disk.read(full(one, path))).toBe('first and last')
  })
})
test('a note put back out of a deleted folder stays when the delete of that folder is sent again (lxorb/orden-issues#2584)', async () => {
  const { account, network, here, there } = await two()
  await here.disk.mkdir(full(here, 'Work'))
  await here.engine.created(full(here, 'Work'), true)
  await move(here, 'Plan.md', 'Work/Plan.md')
  await passes(here, there)
  const theirs = await bin(there, 'Work/Plan.md')
  await binned(here, 'Work/Plan.md', 'before')
  await passes(here, there)
  await theirs('')
  await passes(there, here)
  const words = (await there.disk.read(full(there, 'Work/Plan.md'))) ?? ''
  for (const text of [`${words}more`, words]) {
    await there.disk.typed(full(there, 'Work/Plan.md'), text)
    await there.engine.foreign(full(there, 'Work/Plan.md'))
    await passes(there)
  }
  network.pull = false
  await here.engine.pass('sim')
  const back = await bin(here, 'Work/Plan.md')
  await bin(here, 'Work')
  await here.disk.mkdir(full(here, 'Work'))
  await back('')
  network.pull = true
  await passes(here, there)
  expect(Object.values((await account.view()).texts)).toContain(words)
  for (const one of [here, there]) expect(await one.disk.read(full(one, 'Work/Plan.md'))).toBe(words)
})
describe('a folder the account kept because another device wrote in it (lxorb/orden-issues#2029)', () => {
  test('restored, holds every note it held', async () => {
    const { account, here, there } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    for (const name of ['Plan.md', 'Ideas.md']) await move(here, name, `Work/${name}`)
    await passes(here, there)
    await write(there, 'Work/Ideas.md', 'mk88z from there')
    await passes(there)
    const restore = await bin(here, 'Work')
    await passes(here)
    expect((await account.view()).entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md', 'Work'])
    await restore('Work 2')
    await passes(here, there)
    expect((await account.view()).entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md', 'Work'])
    for (const one of [here, there]) {
      expect(await one.disk.read(full(one, 'Work/Plan.md'))).toBe(SEEDED[0]?.text)
      expect(await one.disk.read(full(one, 'Work/Ideas.md'))).toContain('mk88z')
    }
  })
})
describe('a folder deleted here while another device renames and writes in it (lxorb/orden-issues#3016)', () => {
  const NOTES = ['Work/Named.md', 'Work/Kept.md', 'Work/Same.md', 'Work/In/Deep.md', 'Work/In/Other.md']
  async function filled() {
    const devices = await two()
    for (const name of NOTES) await write(devices.here, name, `the words of ${name}`)
    await passes(devices.here, devices.there)
    return devices
  }
  const shown = (device: FreshDevice) =>
    [...device.disk.files.keys()]
      .map((path) => path.slice(device.space().row.root.length + 1))
      .filter((path) => path.includes('/'))
      .sort()
  const names = async (there: FreshDevice) => {
    await move(there, 'Work/Named.md', 'Work/Renamed.md')
    await move(there, 'Work/In', 'Work/Inner')
    await move(there, 'Work', 'Job')
  }
  test.each(['delete', 'names'])(
    'goes whole when nothing in it was given more than a name, the %s first',
    async (first) => {
      const { account, here, there } = await filled()
      if (first === 'names') {
        await names(there)
        await passes(there)
      }
      await bin(here, 'Work')
      await passes(here)
      if (first === 'delete') await names(there)
      await passes(there, here)
      expect((await account.view()).entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md'])
      for (const one of [here, there]) expect(shown(one)).toEqual([])
    },
  )
  test('brings back only what is written or put there after the delete', async () => {
    const { here, there } = await filled()
    await bin(here, 'Work')
    await passes(here)
    await names(there)
    await write(there, 'Job/Kept.md', 'mk71z from there')
    await write(there, 'Job/New.md', 'mk72z from there')
    await passes(there, here)
    for (const one of [here, there]) expect(shown(one)).toEqual(['Work/Kept.md', 'Work/New.md'])
  })
  test('a note renamed and written in elsewhere stays under its new name', async () => {
    const { here, there } = await filled()
    await bin(here, 'Work')
    await passes(here)
    await move(there, 'Work/Named.md', 'Work/Renamed.md')
    await write(there, 'Work/Renamed.md', 'mk71z from there')
    await passes(there, here)
    for (const one of [here, there]) expect(shown(one)).toEqual(['Work/Renamed.md'])
  })
})
describe('a folder deleted twice because the account kept it the first time (lxorb/orden-issues#2040)', () => {
  test('both deletes restored, the older one too, bring back every note as itself', async () => {
    const { account, here, there } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    for (const name of ['Plan.md', 'Ideas.md']) await move(here, name, `Work/${name}`)
    await passes(here, there)
    await write(there, 'Work/Ideas.md', 'mk88z from there')
    await passes(there)
    const first = await binned(here, 'Work', 'first')
    await passes(here)
    const second = await binned(here, 'Work', 'second')
    await passes(here)
    expect((await account.view()).entries).toEqual([])
    await first('Work 2')
    await passes(here, there)
    await second('Work 2')
    await passes(here, there)
    const { entries, texts } = await account.view()
    expect(entries.map((one) => one.id)).toEqual(expect.arrayContaining(['n1', 'n2']))
    expect(entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md', 'Work'])
    expect(texts.n2).toContain('mk88z')
    for (const one of [here, there]) expect(one.disk.files.size).toBe(2)
  })
})
describe('a folder deleted before the account said it is one it has already (lxorb/orden-issues#2029)', () => {
  test('restored, writes no second copy of its notes', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const network = { answers: true }
    const heard = async (device: string, route: Route, body: Uint8Array) => {
      const answer = await account.handle(device, route, body)
      if (!network.answers) throw new Error('the answer was lost')
      return answer
    }
    const here = await freshDevice({ handle: heard }, 'here')
    const there = await freshDevice(account, 'there')
    for (const one of [here, there]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await passes(here, there)
    await there.disk.mkdir(full(there, 'Work'))
    await there.engine.created(full(there, 'Work'), true)
    await there.disk.typed(full(there, 'Work/Theirs.md'), 'mk88z from there\n')
    await there.engine.created(full(there, 'Work/Theirs.md'), false, 'mk88z from there\n')
    await passes(there)
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    await here.disk.typed(full(here, 'Work/Mine.md'), 'mk77z from here\n')
    await here.engine.created(full(here, 'Work/Mine.md'), false, 'mk77z from here\n')
    network.answers = false
    await here.engine.pass('sim').catch(() => undefined)
    const restore = await bin(here, 'Work')
    network.answers = true
    await passes(here)
    await restore('Work 2')
    await passes(here, there)
    const view = await account.view()
    const names = ['Ideas.md', 'Mine.md', 'Plan.md', 'Theirs.md', 'Work', 'Work 2']
    expect(view.entries.map((one) => one.name).sort()).toEqual(names)
    for (const one of [here, there]) {
      expect(await one.disk.read(full(one, 'Work 2/Mine.md'))).toContain('mk77z')
      expect(await one.disk.read(full(one, 'Work/Theirs.md'))).toContain('mk88z')
    }
  })
})
describe('a folder restored beside itself after a note restored brought it back (lxorb/orden-issues#2060)', () => {
  test('keeps a note whose name a newer note there took, under a free name', async () => {
    const { account, here, there } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    await move(here, 'Plan.md', 'Work/Plan.md')
    const restorePlan = await bin(here, 'Work/Plan.md')
    await here.disk.typed(full(here, 'Work/café.md'), 'mk1z\n')
    await here.engine.created(full(here, 'Work/café.md'), false, 'mk1z\n')
    const restoreWork = await bin(here, 'Work')
    await restorePlan('Work/Plan.md')
    await here.disk.typed(full(here, 'Work/Café.md'), 'mk2z\n')
    await here.engine.created(full(here, 'Work/Café.md'), false, 'mk2z\n')
    await restoreWork('Work 2')
    await passes(here, there)
    const texts = Object.values((await account.view()).texts).join('\n')
    expect(texts).toContain('mk1z')
    expect(texts).toContain('mk2z')
    for (const one of [here, there]) {
      const words = [...one.disk.files.values()].join('\n')
      expect(words).toContain('mk1z')
      expect(words).toContain('mk2z')
    }
  })
})
describe('a folder restored and written in before the account has it back (lxorb/orden-issues#2043)', () => {
  test('keeps what is written in it, in itself and not in a second folder', async () => {
    const { account, here, there } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    await move(here, 'Plan.md', 'Work/Plan.md')
    await passes(here, there)
    const restore = await bin(here, 'Work')
    await passes(here)
    await restore('Work 2')
    await here.disk.mkdir(full(here, 'Work/Old'))
    await here.engine.created(full(here, 'Work/Old'), true)
    await passes(here, there)
    const { entries } = await account.view()
    expect(entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Old', 'Plan.md', 'Work'])
    for (const one of [here, there]) expect(await one.disk.holds(full(one, 'Work'))).toHaveLength(2)
  })
})
describe('an older delete restored after the note came back and was deleted again (lxorb/orden-issues#2083)', () => {
  test.each([
    [false, false],
    [true, false],
    [false, true],
  ])('keeps every word written since, in a folder: %s, with words it had not read: %s', async (folder, unread) => {
    const { account, network, here, there } = await two()
    const [top, note] = folder ? ['Work', 'Work/Plan.md'] : ['Plan.md', 'Plan.md']
    if (folder) {
      await here.disk.mkdir(full(here, 'Work'))
      await here.engine.created(full(here, 'Work'), true)
      await move(here, 'Plan.md', note)
    }
    if (unread) await here.disk.typed(full(here, note), `${(await here.disk.read(full(here, note))) ?? ''}mk10z\n`)
    network.on = false
    const older = await binned(here, top, 'older')
    await write(there, 'Plan.md', 'mk11z from there')
    await passes(there)
    network.on = true
    await passes(here)
    expect(await here.disk.read(full(here, note))).toContain('mk11z')
    network.on = false
    await write(here, note, 'mk12z not sent')
    await binned(here, note, 'newer')
    await older(folder ? 'Work 2' : 'Plan 2.md')
    network.on = true
    await passes(here, there)
    const { texts } = await account.view()
    expect(texts.n1).toContain('mk11z')
    expect(texts.n1).toContain('mk12z')
    if (unread) expect(here.disk.kept.map((one) => one.text).join('\n')).toContain('mk10z')
  })
})
test('a pass moves a folder that is being restored only with everything in it (lxorb/orden-issues#3290)', async () => {
  const { account, here, there } = await two()
  await here.disk.mkdir(full(here, 'Work'))
  await here.engine.created(full(here, 'Work'), true)
  await move(here, 'Plan.md', 'Work/Plan.md')
  await passes(here, there)
  const restore = await bin(here, 'Work')
  await here.disk.mkdir(full(here, 'Work'))
  const [disk, space] = [here.disk, here.space()]
  const [look, placing] = [disk.look.bind(disk), space.placing.bind(space)]
  let stops: () => void = () => undefined
  const stopped = new Promise<void>((resolve) => (stops = resolve))
  vi.spyOn(space, 'placing').mockImplementation((ids, work) => {
    if (ids.some((id) => space.settling.has(id))) stops()
    return placing(ids, work)
  })
  let passed: Promise<unknown> | undefined
  vi.spyOn(disk, 'look').mockImplementation(async (path) => {
    if (path === full(here, 'Work 2/Plan.md') && !passed) {
      await disk.rmdir(full(here, 'Work'))
      passed = here.engine.pass('sim').finally(stops)
      await stopped
    }
    return await look(path)
  })
  await restore('Work 2')
  await passed
  await passes(here, there)
  const words = SEEDED[0]?.text
  expect((await account.view()).texts.n1).toBe(words)
  for (const one of [here, there]) expect(await one.disk.read(full(one, 'Work/Plan.md'))).toBe(words)
  expect([...here.space().entries.values()].map((one) => one.local_path).sort()).toEqual([
    'Ideas.md',
    'Work',
    'Work/Plan.md',
  ])
})
test('a copy that a restore leaves behind goes, though Orden ended before it was removed (lxorb/orden-issues#3304)', async () => {
  const { account, here, there } = await two()
  await write(there, 'Plan.md', 'mk11z')
  await move(there, 'Plan.md', 'Later.md')
  await passes(there)
  const restore = await bin(here, 'Plan.md')
  await passes(here)
  await new Promise<void>((ends) => {
    vi.spyOn(here.disk, 'remove').mockImplementationOnce(() => new Promise(() => ends()))
    void restore('Plan.md')
  })
  const engine = await restarted(here, here.engine)
  await engine.foreign(full(here, 'Plan.md'))
  await passes({ ...here, engine }, there)
  for (const one of [here, there])
    expect([...one.disk.files.keys()].map(nameOf).sort()).toEqual(['Ideas.md', 'Later.md'])
  expect((await account.view()).entries).toHaveLength(2)
})
test('a copy that a restore leaves behind goes where the folder it lies in is spelled another way by now (lxorb/orden-issues#3328)', async () => {
  const { account, here, there } = await two()
  await here.disk.mkdir(full(here, 'Work'))
  await here.engine.created(full(here, 'Work'), true)
  await move(here, 'Plan.md', 'Work/Plan.md')
  await passes(here, there)
  const restore = await bin(here, 'Work/Plan.md')
  await move(here, 'Work', 'work')
  await write(there, 'Work/Plan.md', 'mk11z')
  await move(there, 'Work/Plan.md', 'Later.md')
  await passes(there, here)
  await restore('Work/Plan.md')
  await passes(here, there)
  for (const one of [here, there])
    expect([...one.disk.files.keys()].map(nameOf).sort()).toEqual(['Ideas.md', 'Later.md'])
  expect((await account.view()).entries).toHaveLength(3)
})
test('words typed while nobody looked stay when a pass moves their note as its folder is restored (lxorb/orden-issues#3304)', async () => {
  const { account, here, there } = await two()
  await here.disk.mkdir(full(here, 'Work'))
  await here.engine.created(full(here, 'Work'), true)
  await move(here, 'Plan.md', 'Work/Plan.md')
  await passes(here, there)
  await here.disk.typed(full(here, 'Work/Plan.md'), 'mk22z')
  const restore = await bin(here, 'Work')
  await move(there, 'Work/Plan.md', 'Plan.md')
  await passes(there)
  const look = here.disk.look.bind(here.disk)
  let passed: Promise<unknown> | undefined
  vi.spyOn(here.disk, 'look').mockImplementationOnce(async (path) => {
    passed = here.engine.pass('sim')
    await vi.waitFor(() => expect(here.engine.core.binned.has('n1')).toBe(false))
    return await look(path)
  })
  await restore('Work')
  await passed
  await passes(here, there)
  expect((await account.view()).texts.n1).toContain('mk22z')
})
test('an older delete restored while a pass moves its files keeps the words written since (lxorb/orden-issues#3291)', async () => {
  const { account, network, here, there } = await two()
  await here.disk.mkdir(full(here, 'Work'))
  await here.engine.created(full(here, 'Work'), true)
  await move(here, 'Plan.md', 'Work/Plan.md')
  await passes(here, there)
  network.on = false
  const older = await binned(here, 'Work', 'older')
  await write(there, 'Work/Plan.md', 'mk11z from there')
  await passes(there)
  network.on = true
  await passes(here)
  await binned(here, 'Work/Plan.md', 'newer')
  const { core } = here.engine
  const doc = core.doc.bind(core)
  vi.spyOn(core, 'doc').mockImplementationOnce(async (id) => {
    await here.engine.pass('sim')
    return await doc(id)
  })
  await older('Work 2')
  await passes(here, there)
  expect((await account.view()).texts.n1).toContain('mk11z')
  for (const one of [here, there]) expect(await one.disk.read(full(one, 'Work/Plan.md'))).toContain('mk11z')
})
describe('a folder deleted here after another device moved a folder out of it, unread (lxorb/orden-issues#2108)', () => {
  test.each([false, true])(
    'keeps the moved folder and all it holds, with a restart before the feed: %s',
    async (restart) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const feed = { on: true }
      const here = await freshDevice(account, 'here', {}, (route) => (route === 'feed' && !feed.on ? null : undefined))
      const there = await freshDevice(account, 'there')
      for (const one of [here, there]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
      await passes(here, there)
      await here.disk.mkdir(full(here, 'Work'))
      await here.engine.created(full(here, 'Work'), true)
      await here.disk.mkdir(full(here, 'Work/Old'))
      await here.engine.created(full(here, 'Work/Old'), true)
      await move(here, 'Plan.md', 'Work/Old/Plan.md')
      await passes(here, there)
      await move(there, 'Work/Old', 'Old')
      await passes(there)
      await bin(here, 'Work')
      feed.on = false
      await here.engine.pass('sim')
      feed.on = true
      let engine = here.engine
      if (restart) {
        engine.stop()
        engine = await Engine.start(here.world, here.store.open())
      }
      for (let round = 0; round < 4; round += 1) {
        await engine.pass('sim')
        await there.engine.pass('sim')
      }
      expect((await account.view()).entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Old', 'Plan.md'])
      for (const one of [engine, there.engine]) {
        const live = [...(one.core.spaces.get('sim')?.shown().entries.values() ?? [])].filter((entry) => !entry.deleted)
        expect(live.map((entry) => entry.name).sort()).toEqual(['Ideas.md', 'Old', 'Plan.md'])
      }
      for (const one of [here, there]) expect(await one.disk.read(full(one, 'Old/Plan.md'))).toBe(SEEDED[0]?.text)
    },
  )
})
test.each([false, true])(
  'a folder deleted elsewhere stays deleted when something is restored here in a folder that a third device moved out of it, with the feed read from its start: %s (lxorb/orden-issues#3203)',
  async (whole) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const feed = { on: true }
    const here = await freshDevice(account, 'here', {}, (route) => (route === 'feed' && !feed.on ? null : undefined))
    const [there, third] = [await freshDevice(account, 'there'), await freshDevice(account, 'third')]
    for (const one of [here, there, third]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await passes(here, there, third)
    for (const folder of ['Work', 'Work/Old', 'Work/Old/Sub']) {
      await here.disk.mkdir(full(here, folder))
      await here.engine.created(full(here, folder), true)
    }
    await move(here, 'Plan.md', 'Work/Old/Sub/Plan.md')
    await passes(here, there, third)
    const restore = await bin(here, 'Work/Old/Sub')
    await passes(here, there)
    await bin(there, 'Work')
    await passes(there, here)
    await move(third, 'Work/Old', 'Old')
    await passes(third)
    await restore('Work/Old/Sub 2')
    feed.on = false
    await here.engine.pass('sim')
    feed.on = true
    if (whole) here.engine.core.filesHeard.delete('sim')
    await passes(here, there, third)
    const names = (await account.view()).entries.map((one) => one.name).sort()
    expect(names).toEqual(['Ideas.md', 'Old', 'Plan.md', 'Sub'])
    for (const one of [here, there, third]) {
      const live = [...one.space().shown().entries.values()].filter((entry) => !entry.deleted)
      expect(live.map((entry) => entry.name).sort()).toEqual(names)
      expect(one.disk.folders.has(full(one, 'Work'))).toBe(false)
    }
  },
)
describe('a link or note made on two devices with the same words, binned, put back and renamed before its first pass (lxorb/orden-issues#2112, lxorb/orden-issues#2113)', () => {
  const cases = [
    ['Site.url', 'Later.url', 'Ideas.md'],
    ['Site.url', 'Later.url', ''],
    ['Same.md', 'Kept.md', 'Ideas.md'],
    ['Same.md', 'Kept.md', ''],
    ['Same.md', 'Same 2.md', 'Ideas.md'],
    ['Same.md', 'same.md', ''],
    ['Same.md', 'same.md', 'Ideas.md'],
    ['Work/Same.md', 'Work/Kept.md', 'Work'],
    ['Work/Site.url', 'Work/Later.url', 'Work'],
    ['Work/Same.md', 'Kept.md', 'Work'],
  ] as const
  test.each(cases)('%s keeps its new name %s, binned with %s', async (was, name, other) => {
    const { account, here, there } = await two()
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    await passes(here, there)
    for (const one of [here, there]) {
      await one.disk.typed(full(one, was), 'milk eggs bread\n')
      await one.engine.created(full(one, was), false, 'milk eggs bread\n')
    }
    await passes(there)
    const back = other === 'Work' ? await bin(here, other) : await bin(here, was)
    if (other === 'Ideas.md') await bin(here, other)
    await back(other === 'Work' ? other : was)
    await move(here, was, name)
    await passes(here, there)
    const { entries, texts } = await account.view()
    const byId = new Map(entries.map((one) => [one.id, one]))
    const path = (id: string | null): string => {
      const one = id === null ? undefined : byId.get(id)
      return one ? (one.parent === null ? one.name : `${path(one.parent)}/${one.name}`) : ''
    }
    expect(entries.map((one) => path(one.id))).toContain(name)
    for (const one of [here, there]) {
      const live = [...one.space().shown().entries.values()].filter((entry) => !entry.deleted)
      expect(live.map((entry) => entry.name).sort()).toEqual(entries.map((one) => one.name).sort())
    }
    expect(await here.disk.read(full(here, name))).toBe('milk eggs bread\n')
    const renamed = entries.find((one) => path(one.id) === name)
    if (renamed && name.endsWith('.md')) expect(texts[renamed.id]).toBe('milk eggs bread\n')
  })
})
describe('the name of a note is the one a person gave it last (lxorb/orden-issues#2735)', () => {
  const made = async (one: FreshDevice, path: string, words: string) => {
    await one.disk.typed(full(one, path), words)
    await one.engine.created(full(one, path), false, words)
  }
  const shows = async (account: ReferenceAccount, names: string[], ...devices: FreshDevice[]) => {
    const { entries } = await account.view()
    expect(entries.flatMap((one) => (one.kind === 'note' ? [one.name] : [])).sort()).toEqual(names)
    for (const one of devices) expect([...one.disk.files.keys()].map((path) => nameOf(path)).sort()).toEqual(names)
  }
  test('a move beside a note of the same name takes back no name given elsewhere', async () => {
    const { account, here, there } = await two()
    await made(here, 'Work/Plan.md', 'other')
    await passes(here, there)
    await move(there, 'Plan.md', 'Review.md')
    await there.engine.pass('sim')
    await move(here, 'Plan.md', 'Work/Plan 2.md')
    await passes(here, there)
    await shows(account, ['Ideas.md', 'Plan.md', 'Review.md'], here, there)
  })
  test('a folder with a dot in its name, moved beside one of the same name, takes back no name given elsewhere', async () => {
    const { account, here, there } = await two()
    for (const path of ['v1.2', 'Box', 'Box/v1.2']) {
      await here.disk.mkdir(full(here, path))
      await here.engine.created(full(here, path), true)
    }
    await passes(here, there)
    await move(there, 'v1.2', 'Release')
    await there.engine.pass('sim')
    await move(here, 'v1.2', 'Box/v1.2 2')
    await passes(here, there)
    const folders = (await account.view()).entries.flatMap((one) => (one.kind === 'folder' ? [one.name] : []))
    expect(folders.sort()).toEqual(['Box', 'Release', 'v1.2'])
  })
  test('a note put back before it ever synced leaves the one made in its place its name', async () => {
    const { account, here, there } = await two()
    await made(here, 'Idea.md', 'first')
    const back = await bin(here, 'Idea.md')
    await made(here, 'Idea.md', 'second')
    await back('Idea 2.md')
    await passes(here, there)
    await shows(account, ['Idea 2.md', 'Idea.md', 'Ideas.md', 'Plan.md'], here, there)
    expect(await there.disk.read(full(there, 'Idea.md'))).toBe('second')
  })
})
test('a name that grew a run of " 2" elsewhere, renamed here, keeps the new name on a device that saw the run (lxorb/orden-issues#2113)', async () => {
  const { account, here, there } = await two()
  const run = { op: 'third.1', t: 'rename', id: 'n2', name: 'Ideas 2 2.md', seen: 2 }
  await account.handle('third', 'ops', frame({ ops: [run] }))
  await there.engine.pass('sim')
  await here.engine.pass('sim')
  await move(here, 'Ideas 2 2.md', 'Later.md')
  await passes(here, there)
  expect((await account.view()).entries.map((one) => one.name).sort()).toEqual(['Later.md', 'Plan.md'])
})
test('a folder made and deleted inside a folder deleted elsewhere is still sent, so the folder it brought back stays as this device showed it (lxorb/orden-issues#2116)', async () => {
  const { account, here, there } = await two()
  await here.disk.mkdir(full(here, 'Work'))
  await here.engine.created(full(here, 'Work'), true)
  await passes(here, there)
  const work = (await account.view()).entries.find((one) => one.name === 'Work')?.id ?? ''
  await account.handle('third', 'ops', frame({ ops: [{ op: 'third.1', t: 'delete', id: work, seen: 99 }] }))
  await here.engine.pass('sim')
  const { core } = here.engine
  const space = here.space()
  expect(space.entries.get(work)?.deleted).toBe(true)
  const seen = space.row.cursor
  for (const op of [
    { op: core.nextId('o'), t: 'mkdir', id: 'inner', parent: work, name: 'Inner', seen },
    { op: core.nextId('o'), t: 'delete', id: 'inner', seen },
  ] as const) {
    core.queue(space, { t: 'op', op })
  }
  expect(space.isLive(work)).toBe(true)
  await passes(here)
  expect((await account.view()).entries.map((one) => one.name)).toContain('Work')
})
describe('a note made on two devices with the same words, renamed or moved here while it joins its twin (lxorb/orden-issues#2121)', () => {
  const cases = (['rename', 'move'] as const).flatMap((t) =>
    (['between passes', 'during the pass', 'after the delete'] as const).flatMap((when) =>
      [false, true].map((gone) => [t, when, gone] as const),
    ),
  )
  test.each(cases)('the %s made %s holds, the twin deleted elsewhere: %s', async (t, when, gone) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const net: { feed: boolean; late?: () => void } = { feed: true }
    const here = await freshDevice(account, 'here', {}, (route) => {
      if (route !== 'feed') return undefined
      net.late?.()
      delete net.late
      return net.feed ? undefined : null
    })
    const there = await freshDevice(account, 'there')
    for (const one of [here, there]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await passes(here, there)
    await here.disk.mkdir(full(here, 'Work'))
    await here.engine.created(full(here, 'Work'), true)
    await passes(here, there)
    for (const one of [here, there]) {
      await one.disk.typed(full(one, 'Same.md'), 'milk eggs bread\n')
      await one.engine.created(full(one, 'Same.md'), false, 'milk eggs bread\n')
    }
    await passes(there)
    const id = (device: FreshDevice, name: string) =>
      [...device.space().entries.values()].find((one) => one.name === name && !one.deleted)?.id ?? ''
    const [mine, twin, work] = [id(here, 'Same.md'), id(there, 'Same.md'), id(here, 'Work')]
    net.feed = false
    await here.engine.pass('sim')
    net.feed = true
    expect(here.space().outbox.some(({ record }) => record.t === 'merge' && record.merge.into === twin)).toBe(true)
    if (gone) await account.handle('third', 'ops', frame({ ops: [{ op: 'third.1', t: 'delete', id: twin, seen: 99 }] }))
    const { core } = here.engine
    const space = here.space()
    const queue = () => {
      const seen = when === 'after the delete' ? 99 : space.row.cursor
      const op =
        t === 'rename'
          ? ({ op: core.nextId('o'), t, id: mine, name: 'Kept.md', seen } as const)
          : ({ op: core.nextId('o'), t, id: mine, parent: work, seen } as const)
      core.queue(space, { t: 'op', op }, seen)
    }
    if (when === 'during the pass') net.late = queue
    else queue()
    await passes(here, there)
    const { entries, texts } = await account.view()
    const byId = new Map(entries.map((one) => [one.id, one]))
    const path = (one: { parent: string | null; name: string }): string => {
      const above = one.parent === null ? undefined : byId.get(one.parent)
      return above ? `${path(above)}/${one.name}` : one.name
    }
    const kept = entries.filter((one) => texts[one.id] === 'milk eggs bread\n').map(path)
    expect(kept).toEqual([t === 'rename' ? 'Kept.md' : 'Work/Same.md'])
  })
})
function away(device: FreshDevice) {
  const root = device.space().row.root
  const there = { yes: true }
  device.world.drives = true
  device.world.rootIdentity = () => Promise.resolve(there.yes ? 'disk' : null)
  return async () => {
    there.yes = false
    for (const path of [...device.disk.files.keys()]) if (path.startsWith(`${root}/`)) await device.disk.remove(path)
    device.disk.folders.delete(root)
  }
}
describe('a paired space whose folder is away, kept because it holds something unsent (lxorb/orden-issues#2223)', () => {
  test('sends the words written here and not sent yet while its folder is away', async () => {
    const { account, network, here, there } = await two()
    network.on = false
    const at = full(here, 'Plan.md')
    await here.disk.typed(at, `${(await here.disk.read(at)) ?? ''}\nmk77z not sent\n`)
    await here.engine.foreign(at)
    await away(here)()
    network.on = true
    await passes(here, there)
    const view = await account.view()
    expect(view.texts.n1).toContain('mk77z')
  })
  test('sends a delete made here and not sent yet while its folder is away', async () => {
    const { account, network, here, there } = await two()
    network.on = false
    const at = full(here, 'Plan.md')
    await here.engine.removing(at, async () => {
      await here.disk.remove(at)
      return null
    })
    await away(here)()
    network.on = true
    await passes(here, there)
    const view = await account.view()
    expect(view.entries.map((one) => one.name)).toEqual(['Ideas.md'])
  })
})
describe('a note brought back from Recently deleted that does not read as words (lxorb/orden-issues#2238)', () => {
  test('is not made empty: it is said unsynced, keeps its bytes and its id, and goes with its words once it reads', async () => {
    const { account, network, here } = await two()
    network.on = false
    const at = full(here, 'Latin.md')
    await here.disk.typed(at, '# Latin\n')
    await here.engine.created(at, false, '# Latin\n')
    const id = here.engine.entryAt(at)?.id
    const told: string[] = []
    here.engine.on('unsynced', (event) => told.push(event.name))
    await here.engine.removing(at, async () => {
      await here.disk.remove(at)
      return 'Latin.md'
    })
    await here.engine.pass('sim')
    const latin = new Uint8Array([0x23, 0x20, 0xe9, 0x0a])
    await here.disk.writeBytes(at, latin)
    await here.engine.restored(at, 'Latin.md')
    network.on = true
    await passes(here)
    expect(told).toEqual(['Latin'])
    expect(here.disk.bytes.get(at)).toEqual(latin)
    expect((await account.view()).entries.some((one) => one.name === 'Latin.md')).toBe(false)
    await here.disk.typed(at, '# Latin, saved again as words\n')
    await here.engine.foreign(at)
    await passes(here)
    const view = await account.view()
    const latinNote = view.entries.find((one) => one.name === 'Latin.md')
    expect(latinNote?.id).toBe(id)
    expect(view.texts[latinNote?.id ?? '']).toBe('# Latin, saved again as words\n')
  })
})
describe('a note put back while a folder it is in gets another name here (lxorb/orden-issues#3331)', () => {
  async function thrown(path: string, sent: boolean, elsewhere: boolean) {
    const { account, here, there } = await two()
    for (const folder of ['Work', 'Work/In']) {
      await here.disk.mkdir(full(here, folder))
      await here.engine.created(full(here, folder), true)
    }
    const at = full(here, path)
    const make = async () => {
      await here.disk.typed(at, 'mk31z')
      await here.engine.created(at, false, 'mk31z')
    }
    if (sent) await make()
    await passes(here, there)
    if (elsewhere) await move(there, 'Work', 'Old')
    await passes(there)
    if (!sent) await make()
    const id = here.engine.entryAt(at)?.id
    await bin(here, path)
    const putBack = async () => {
      const to = here.disk.folderAt(folderOf(at)) ? at : full(here, nameOf(at))
      await here.disk.typed(to, 'mk31z')
      return here.engine.restored(to, path)
    }
    const kept = async () => {
      await passes(here, there)
      const { entries, texts } = await account.view()
      return entries.filter((one) => texts[one.id] === 'mk31z').map((one) => one.id)
    }
    return { here, id, putBack, kept }
  }
  async function crossed(path: string, sent: boolean, elsewhere: boolean, backFirst: boolean, gap: number) {
    const { here, id, putBack, kept } = await thrown(path, sent, elsewhere)
    let [calls, back, renamed]: [number, Promise<boolean> | null, Promise<unknown> | null] = [0, null, null]
    const restores = () => (back ??= putBack())
    const [was, now] = [full(here, 'Work'), full(here, 'Old')]
    const byHand = async () => {
      for (let looked = 0; looked < 12; looked += 1) await here.disk.exists(was)
      await here.disk.move(was, now)
    }
    const renames = () => (renamed ??= elsewhere ? here.engine.pass('sim') : here.engine.moving(was, now, byHand))
    const [first, second] = backFirst ? [restores, renames] : [renames, restores]
    for (const act of ['look', 'exists', 'folder', 'holds', 'move'] as const) {
      const plain = here.disk[act].bind(here.disk) as (...asked: unknown[]) => Promise<unknown>
      const counted = (...asked: unknown[]) => {
        calls += 1
        if (calls === gap) void second()
        return plain(...asked)
      }
      Object.assign(here.disk, { [act]: counted })
    }
    await first()
    await second()
    const done = await restores()
    return { calls, said: { gap, done, kept: await kept() }, wanted: { gap, done: true, kept: [id] } }
  }
  const either = [true, false]
  const cases = ['Work/New.md', 'Work/In/New.md'].flatMap((path) =>
    either.flatMap((sent) =>
      either.flatMap((elsewhere) => either.map((backFirst) => [path, sent, elsewhere, backFirst] as const)),
    ),
  )
  test.each(cases)('%s, on the account: %s, renamed elsewhere: %s, put back first: %s', async (...asked) => {
    let gap = 0
    for (let calls = 1; gap <= calls; gap += 1) {
      const one = await crossed(...asked, gap)
      calls = Math.max(calls, one.calls)
      expect(one.said).toEqual(one.wanted)
    }
    expect(gap).toBeGreaterThan(3)
  })
})
