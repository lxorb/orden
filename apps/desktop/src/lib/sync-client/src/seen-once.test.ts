import '../../sync-ports'
import { hash32 } from '@orden/sync-core'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { describe, expect, test, vi } from 'vitest'
import { hearing } from '../test/hearing'
import { type FreshDevice, freshDevice, restarted } from '../test/sim-device'
import type { MemoryDisk } from './memory-disk'
import { firstPass } from './migrate'

const at = vi.hoisted(() => ({ list: (): { path: string }[] => [] }))
vi.mock('../../crate/src/api', () => ({ scanSpace: () => Promise.resolve(at.list()) }))
const { scanned } = await import('./watching')
const [ROOT, PLAN] = ['/fresh/here', '/fresh/here/Plan.md']
async function synced() {
  const account = new ReferenceAccount(new Clock(), [])
  const here = await freshDevice(account, 'here', { 'Plan.md': 'words', 'New.md': 'new' })
  const there = await freshDevice(account, 'there')
  const { disk } = here
  at.list = () => [...disk.files].map(([path, text]) => ({ path, dir: false, mtime: hash32(text), size: text.length }))
  for (const one of [here, there, here, there]) {
    expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await one.engine.pass('sim')
  }
  return { account, here, there, disk }
}
async function told(change: (there: FreshDevice, disk: MemoryDisk) => Promise<void>, reads: boolean) {
  const { account, here, there, disk } = await synced()
  const how = { engine: here.engine, ready: () => true, changed: () => undefined }
  const { say } = await hearing(how)
  await scanned(how, ROOT)
  await change(there, disk)
  await here.engine.pass('sim')
  const look = vi.spyOn(disk, 'look')
  if (!reads) look.mockResolvedValue({ kind: 'unread' })
  const event = at.list().find((one) => one.path === PLAN)
  await say({ changes: [{ ...event, kind: 'modified', id: null }] })
  look.mockRestore()
  const engine = await restarted(here, here.engine)
  const again = vi.spyOn(disk, 'look')
  await scanned({ ...how, engine }, ROOT)
  const looked = again.mock.calls.length
  await engine.pass('sim')
  return { looked, words: Object.values((await account.view()).texts) }
}
test('a note another device changed is read when the watcher tells of it, and not again at the next start (lxorb/orden-issues#2810)', async () => {
  const { looked, words } = await told(async (there) => {
    await there.disk.typed('/fresh/there/Plan.md', 'other words')
    await there.engine.foreign('/fresh/there/Plan.md')
    await there.engine.pass('sim')
  }, true)
  expect(looked).toBe(0)
  expect(words).toContain('other words')
})
test('a note another program changed, which could not be read when the watcher told of it, is read at the next start', async () => {
  const { words } = await told((_, disk) => disk.typed(PLAN, 'other words'), false)
  expect(words).toContain('other words')
})
test('a change told while an older read of the note is still under way is read at the next start', async () => {
  const { account, here, disk } = await synced()
  const world = here.engine.core.world as { digest: (text: string) => Promise<string> }
  const { digest } = world
  let end: () => void = () => undefined
  const ended = new Promise<void>((resolve) => (end = resolve))
  const digesting = vi.fn(async (text: string) => {
    await ended
    return digest(text)
  })
  world.digest = digesting
  const older = here.engine.foreign(PLAN)
  await vi.waitFor(() => expect(digesting).toHaveBeenCalled())
  await disk.typed(PLAN, 'other words')
  const look = vi.spyOn(disk, 'look').mockResolvedValue({ kind: 'unread' })
  const [stamp] = at.list().filter((one) => one.path === PLAN) as unknown as [{ mtime: number; size: number }]
  const newer = here.engine.foreign(PLAN, false, stamp)
  await vi.waitFor(() => expect(here.engine.core.stampWaiting.size).toBe(1))
  end()
  await Promise.all([older, newer])
  look.mockRestore()
  const engine = await restarted(here, here.engine)
  await scanned({ engine, ready: () => true, changed: () => undefined }, ROOT)
  await engine.pass('sim')
  expect(Object.values((await account.view()).texts)).toContain('other words')
})
test.each([
  ['', false],
  [', a refused write among them', true],
])(
  'of 250 files put into a space by another program all are taken up, written down by the hundred and not one by one%s (lxorb/orden-issues#3244)',
  async (_, refused) => {
    const { account, here, disk } = await synced()
    for (let one = 0; one < 250; one += 1) disk.files.set(`${ROOT}/Put ${String(one)}.md`, `put ${String(one)}`)
    const written = vi.spyOn(here.engine.core.store, 'write')
    if (refused) written.mockRejectedValueOnce(new Error('the disk is full'))
    const scan = scanned({ engine: here.engine, ready: () => true, changed: () => undefined }, ROOT)
    if (refused) await expect(scan).rejects.toThrow('the disk is full')
    else await scan
    expect(written.mock.calls.length).toBeLessThan(12)
    const engine = await restarted(here, here.engine)
    await engine.pass('sim')
    expect(Object.values((await account.view()).texts).filter((text) => text.startsWith('put '))).toHaveLength(250)
  },
)

describe('a file is what it was only while its mark stands, whatever its size and time say (lxorb/orden-issues#3192)', () => {
  async function marked(files: Record<string, string>) {
    const account = new ReferenceAccount(new Clock(), [])
    const here = await freshDevice(account, 'here')
    const { disk } = here
    for (const [name, words] of Object.entries(files)) await disk.typed(`${ROOT}/${name}`, words)
    const marks = new Map(Object.keys(files).map((name) => [name, `${name} 1`]))
    const listed = (name: string) => ({ path: `${ROOT}/${name}`, dir: false, mtime: 1, size: 5, mark: marks.get(name) })
    at.list = () => {
      const names = [...disk.files.keys()].map((path) => path.slice(ROOT.length + 1))
      const folders = [...new Set(names.flatMap((name) => /^(.*)\//.exec(name)?.[1] ?? []))]
      return [...folders.map((name) => ({ ...listed(name), dir: true })), ...names.map(listed)]
    }
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    let engine = here.engine
    const start = async () => {
      engine = await restarted(here, engine)
      const look = vi.spyOn(disk, 'look')
      const moved = vi.fn(() => Promise.resolve())
      await scanned({ engine, ready: () => true, changed: () => undefined, moved }, ROOT)
      const looked = new Set(look.mock.calls.map(([path]) => path.slice(ROOT.length + 1)))
      look.mockRestore()
      for (let round = 0; round < 2; round += 1) await engine.pass('sim')
      return { looked: [...looked], moved: moved.mock.calls }
    }
    const held = async () => {
      const { entries, texts } = await account.view()
      return Object.fromEntries(entries.map((one) => [one.name, texts[one.id]]))
    }
    const rows = () => [...(engine.core.spaces.get('sim')?.entries.values() ?? [])]
    const put = (row: object) => {
      for (const one of rows()) engine.core.spaces.get('sim')?.put(one, row)
      return engine.core.commit()
    }
    await start()
    await start()
    return { account, disk, marks, start, held, rows, put }
  }
  const TWO = { 'One.md': 'one 1', 'Two.md': 'two 2' }
  test('two notes of one size and time that changed places are read, and nothing else ever is', async () => {
    const { disk, marks, start, held } = await marked({ ...TWO, 'Still.md': 'still' })
    expect((await start()).looked).toEqual([])
    for (const [name, words] of [
      ['One.md', TWO['Two.md']],
      ['Two.md', TWO['One.md']],
    ] as const) {
      disk.files.set(`${ROOT}/${name}`, words)
      marks.set(name, `${name} 2`)
    }
    const { looked } = await start()
    expect(looked).not.toContain('Still.md')
    expect(await held()).toEqual({ 'One.md': 'two 2', 'Two.md': 'one 1', 'Still.md': 'still' })
    expect((await start()).looked).toEqual([])
  })
  test('what an older Orden kept without a mark is not read again, and has its mark from then on', async () => {
    const { disk, marks, start, held, put } = await marked(TWO)
    await put({ mark: null })
    expect((await start()).looked).toEqual([])
    disk.files.set(`${ROOT}/One.md`, 'other')
    marks.set('One.md', 'One.md 2')
    await start()
    expect(await held()).toEqual({ ...TWO, 'One.md': 'other' })
  })
  test('a mark that moved over the same words is read once and sends nothing', async () => {
    const { account, marks, start, rows } = await marked(TWO)
    const before = JSON.stringify(await account.view())
    marks.set('One.md', 'One.md 2')
    expect((await start()).looked).toEqual(['One.md'])
    expect(rows().map((one) => one.mark)).toContain('One.md 2')
    expect(JSON.stringify(await account.view())).toBe(before)
    expect((await start()).looked).toEqual([])
  })
  test('a file whose mark could not settle is read at the next start', async () => {
    const { disk, marks, start, held } = await marked(TWO)
    marks.set('One.md', '')
    await start()
    disk.files.set(`${ROOT}/One.md`, 'other')
    await start()
    expect(await held()).toEqual({ ...TWO, 'One.md': 'other' })
  })
  test('a name changed only in its case is the name the folder lists', async () => {
    const { disk, marks, start, held } = await marked({ 'One.md': 'one 1', 'Trip/Two.md': 'two 2' })
    await disk.move(`${ROOT}/One.md`, `${ROOT}/one.md`)
    await disk.move(`${ROOT}/Trip`, `${ROOT}/trip`)
    marks.set('one.md', 'one.md 2').set('trip/Two.md', 'Trip/Two.md 1')
    expect((await start()).moved).toEqual([
      [`${ROOT}/Trip`, `${ROOT}/trip`, 'folder'],
      [`${ROOT}/One.md`, `${ROOT}/one.md`, 'file'],
    ])
    expect(await held()).toEqual({ 'one.md': 'one 1', trip: undefined, 'Two.md': 'two 2' })
    expect(await start()).toEqual({ looked: [], moved: [] })
  })
  test('a file beside the note, with its name in another case, does not take the note over', async () => {
    const { disk, start, held } = await marked(TWO)
    Object.assign(disk, { platform: 'other' })
    disk.files.set(`${ROOT}/one.md`, 'other')
    expect((await start()).moved).toEqual([])
    expect([...disk.files]).toEqual(
      expect.arrayContaining([
        [`${ROOT}/One.md`, 'one 1'],
        [`${ROOT}/one.md`, 'other'],
      ]),
    )
    expect(await held()).toMatchObject(TWO)
  })
})
