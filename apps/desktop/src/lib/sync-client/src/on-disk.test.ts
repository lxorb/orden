import { describe, expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { noteOf } from '../test/note-of'
import { type FreshDevice, freshDevice } from '../test/sim-device'
import { firstPass } from './migrate'

async function two() {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const here = await freshDevice(account, 'here')
  const there = await freshDevice(account, 'there')
  for (const one of [here, there]) {
    expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await one.engine.pass('sim')
  }
  return { here, there }
}
const full = (device: FreshDevice, path: string) => `${device.space().row.root}/${path}`
async function move(device: FreshDevice, from: string, to: string) {
  const [was, now] = [full(device, from), full(device, to)]
  await device.engine.moving(was, now, () => device.disk.move(was, now))
}
async function mkdir(device: FreshDevice, path: string) {
  await device.disk.mkdir(full(device, path))
  await device.engine.created(full(device, path), true)
}
async function passes(...devices: FreshDevice[]) {
  for (let round = 0; round < 4; round += 1) for (const one of devices) await one.engine.pass('sim')
}
function onDisk(device: FreshDevice): string[] {
  const root = `${device.space().row.root}/`
  return [...device.disk.folders, ...device.disk.files.keys()]
    .filter((one) => one.startsWith(root))
    .map((one) => one.slice(root.length))
    .sort()
}
test('a file written by another program takes no word from a note before a version holds it (lxorb/orden-issues#3028)', async () => {
  const { here, there } = await two()
  const at = full(here, 'Plan.md')
  const words = (await here.disk.read(at)) ?? ''
  const versions = () => here.disk.kept.map(({ text }) => text)
  const keep = here.disk.keep.bind(here.disk)
  here.disk.keep = () => Promise.resolve(false)
  await here.disk.typed(at, 'Only this.\n')
  await passes(here, there)
  expect(await there.disk.read(full(there, 'Plan.md'))).toBe(words)
  expect(await here.disk.read(at)).toBe('Only this.\n')
  here.disk.keep = keep
  await here.engine.foreign(at)
  await passes(here, there)
  expect(await there.disk.read(full(there, 'Plan.md'))).toBe('Only this.\n')
  expect(versions()).toContain(words)
})
test('a save of this app keeps no version of the words it was typed over, only of those it never saw (lxorb/orden-issues#3255)', async () => {
  const { here } = await two()
  const at = full(here, 'Plan.md')
  const written = async (words: string) => {
    const over = (await here.disk.read(at)) ?? ''
    await here.disk.typed(at, words)
    return { words, over }
  }
  await here.engine.saved(at, await written('One.\n'))
  const quick = [await written('Two.\n'), await written('Three.\n'), await written('Four.\n')]
  await Promise.all(quick.map((one) => here.engine.saved(at, one)))
  expect(here.disk.kept).toEqual([])
  await here.disk.typed(at, 'Of another program.\n')
  await here.engine.saved(at, await written('Five.\n'))
  expect(here.disk.kept.map(({ text }) => text)).toEqual(['Four.\n'])
})
test('a change from the account takes no word from a file before a version holds it (lxorb/orden-issues#3195)', async () => {
  const { here, there } = await two()
  const at = full(here, 'Plan.md')
  const words = (await here.disk.read(at)) ?? ''
  const keep = here.disk.keep.bind(here.disk)
  here.disk.keep = () => Promise.resolve(false)
  await there.disk.typed(full(there, 'Plan.md'), 'Only this.\n')
  await there.engine.foreign(full(there, 'Plan.md'))
  await passes(there, here)
  expect(await here.disk.read(at)).toBe(words)
  here.disk.keep = keep
  await passes(here, there)
  expect(await here.disk.read(at)).toBe('Only this.\n')
  expect(here.disk.kept.map(({ text }) => text)).toContain(words)
})
describe('the files on a device are what the app shows (lxorb/orden-issues#2043)', () => {
  test('a note deleted while sync moves it away takes no other note that lands at its path', async () => {
    const { here, there } = await two()
    await move(there, 'Plan.md', 'Plans.md')
    await move(there, 'Ideas.md', 'Plan.md')
    await passes(there)
    const at = full(here, 'Plan.md')
    const moves = here.disk.move.bind(here.disk)
    let removal: Promise<void> | undefined
    here.disk.move = async (from, to) => {
      await moves(from, to)
      removal ??= expect(
        here.engine.removing(at, async () => {
          await passing
          await here.disk.remove(at)
        }),
      ).rejects.toThrow('changed since it was read')
    }
    const passing = here.engine.pass('sim')
    await passing
    await removal
    await passes(here, there)
    for (const one of [here, there]) expect(onDisk(one)).toEqual(['Plan.md', 'Plans.md'])
  })
  test('a note restored after its folder was renamed leaves no empty folder of the old name', async () => {
    const { here, there } = await two()
    await mkdir(here, 'Work')
    await move(here, 'Plan.md', 'Work/Plan.md')
    await passes(here, there)
    const at = full(here, 'Work/Plan.md')
    const words = await here.disk.read(at)
    await here.engine.removing(at, async () => {
      await here.disk.remove(at)
      return 'back'
    })
    await passes(here)
    await move(here, 'Work', 'Old')
    await passes(here)
    await here.disk.typed(at, words ?? '')
    expect(await here.engine.restored(at, 'back')).toBe(true)
    await passes(here, there)
    for (const one of [here, there]) expect(onDisk(one)).toEqual(['Ideas.md', 'Old', 'Old/Plan.md'])
  })
  test('a folder put back from the trash beside its namesake, which a note put back first brought back, knows every file it brings (lxorb/orden-issues#2070)', async () => {
    const { here, there } = await two()
    await mkdir(here, 'Work')
    await mkdir(here, 'Work/work')
    await move(here, 'Plan.md', 'Work/work/Plan.md')
    await move(here, 'Ideas.md', 'Work/Ideas.md')
    await passes(here, there)
    const trash = async (path: string, back: string) => {
      const words = (await here.disk.read(full(here, path))) ?? ''
      await here.engine.removing(full(here, path), async () => {
        await here.disk.remove(full(here, path))
        return back
      })
      return words
    }
    const ideas = await trash('Work/Ideas.md', 'ideas')
    const plan = (await here.disk.read(full(here, 'Work/work/Plan.md'))) ?? ''
    await trash('Work', 'work')
    await passes(here)
    await here.disk.typed(full(here, 'Work/Ideas.md'), ideas)
    expect(await here.engine.restored(full(here, 'Work/Ideas.md'), 'ideas')).toBe(true)
    await passes(here)
    await here.disk.typed(full(here, 'Work 2/work/Plan.md'), plan)
    expect(await here.engine.restored(full(here, 'Work 2'), 'work')).toBe(true)
    expect(onDisk(here).filter((path) => !here.space().knownAt(path))).toEqual([])
    await passes(here, there, here)
    expect(onDisk(here)).toEqual(['Work', 'Work/Ideas.md', 'Work/work', 'Work/work/Plan.md'])
    expect(onDisk(there)).toEqual(onDisk(here))
  })
  test('a folder put back into a folder not yet where the app shows it goes into that folder and makes no folder nobody holds (lxorb/orden-issues#2080)', async () => {
    const { here, there } = await two()
    await mkdir(here, 'Work')
    await mkdir(here, 'Inner')
    await passes(here, there)
    await move(there, 'Work', 'Plans')
    await passes(there)
    const work = here.space().knownAt('Work')
    if (!work) throw new Error('no Work')
    here.engine.core.inHand.set(work.id, 1)
    await here.engine.pass('sim')
    await move(here, 'Inner', 'Work/Inner')
    await here.engine.removing(full(here, 'Work/Inner'), async () => {
      await here.disk.remove(full(here, 'Work/Inner'))
      return 'inner'
    })
    const space = here.space()
    space.unqueue(space.outbox.filter(({ record }) => record.t === 'op' && record.op.t === 'delete'))
    await here.disk.mkdir(full(here, 'Work/Inner'))
    expect(await here.engine.restored(full(here, 'Work/Inner'), 'inner')).toBe(true)
    expect(onDisk(here).filter((path) => !here.space().knownAt(path))).toEqual([])
    here.engine.core.inHand.delete(work.id)
    await passes(here, there, here)
    for (const one of [here, there]) expect(onDisk(one)).toEqual(['Ideas.md', 'Plan.md', 'Plans', 'Plans/Inner'])
  })
  test.each(['New.md', 'Sub'])(
    '%s made elsewhere in a folder not yet where the app shows it goes into that folder and makes no folder nobody holds (lxorb/orden-issues#2080)',
    async (name) => {
      const { here, there } = await two()
      await mkdir(here, 'Work')
      await passes(here, there)
      await move(there, 'Work', 'Plans')
      if (name === 'Sub') await mkdir(there, `Plans/${name}`)
      else {
        await there.disk.typed(full(there, `Plans/${name}`), 'mk1z')
        await there.engine.created(full(there, `Plans/${name}`), false, 'mk1z')
      }
      await passes(there)
      const work = here.space().knownAt('Work')
      if (!work) throw new Error('no Work')
      here.engine.core.inHand.set(work.id, 1)
      await here.engine.pass('sim')
      expect(onDisk(here).filter((path) => !here.space().knownAt(path))).toEqual([])
      here.engine.core.inHand.delete(work.id)
      await passes(here, there, here)
      for (const one of [here, there]) expect(onDisk(one)).toEqual(['Ideas.md', 'Plan.md', 'Plans', `Plans/${name}`])
    },
  )
  test('a note named as a folder that must be made where the note is moves out of the way first', async () => {
    const { here, there } = await two()
    await mkdir(here, 'P')
    await passes(here, there)
    await move(there, 'Ideas.md', 'Old')
    await passes(there, here)
    await move(there, 'Old', 'P/Old')
    await mkdir(there, 'Box')
    await move(there, 'P', 'Box/P')
    await move(there, 'Box', 'Old')
    await passes(there, here)
    for (const one of [here, there]) expect(onDisk(one)).toEqual(['Old', 'Old/P', 'Old/P/Old', 'Plan.md'])
  })
  test('two notes each named as the folder the other must go into both reach their folders', async () => {
    const { here, there } = await two()
    await move(here, 'Plan.md', 'Old')
    await move(here, 'Ideas.md', 'work')
    await passes(here, there)
    await move(there, 'Old', 'Plan')
    await move(there, 'work', 'Ideas')
    await mkdir(there, 'Old')
    await mkdir(there, 'work')
    await move(there, 'Plan', 'work/Plan')
    await move(there, 'Ideas', 'Old/Ideas')
    await move(there, 'work/Plan', 'work/Old')
    await move(there, 'Old/Ideas', 'Old/work')
    await passes(there, here)
    for (const one of [here, there]) expect(onDisk(one)).toEqual(['Old', 'Old/work', 'work', 'work/Old'])
  })
})
describe('a note found at the first pass that does not read as words (lxorb/orden-issues#2238)', () => {
  test('gets an entry without words, sends nothing, and keeps its file as it is', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(account, 'here')
    const latin = new Uint8Array([0x23, 0x20, 0xe9, 0x0a])
    await here.disk.writeBytes(full(here, 'Latin.md'), latin)
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    const latinNote = here.space().knownAt('Latin.md')
    expect(latinNote?.kind).toBe('note')
    expect((await noteOf(here.engine, latinNote?.id ?? ''))?.text()).toBe('')
    expect((await account.view()).entries.some((one) => one.name === 'Latin.md')).toBe(false)
    expect(here.disk.bytes.get(full(here, 'Latin.md'))).toEqual(latin)
  })
})
describe('a note this device changes while sync writes what another device changed (lxorb/orden-issues#2268)', () => {
  test('keeps both, on both devices, and in the account', async () => {
    const { here, there } = await two()
    const [atHere, atThere] = [full(here, 'Plan.md'), full(there, 'Plan.md')]
    await there.disk.typed(atThere, `${(await there.disk.read(atThere)) ?? ''}mk22z from there\n`)
    await there.engine.foreign(atThere)
    await passes(there)
    const synced = here.disk.write.bind(here.disk)
    let saving = true
    here.disk.write = async (path, text, was) => {
      if (saving && path === atHere) {
        saving = false
        await here.disk.typed(path, `${(await here.disk.read(path)) ?? ''}mk33z typed here\n`)
      }
      return synced(path, text, was)
    }
    await passes(here, there, here)
    for (const one of [here, there]) {
      const words = (await one.disk.read(full(one, 'Plan.md'))) ?? ''
      expect(words).toContain('mk22z from there')
      expect(words).toContain('mk33z typed here')
    }
  })
})
