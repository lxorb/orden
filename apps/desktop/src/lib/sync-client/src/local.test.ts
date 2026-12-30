import { describe, expect, test, vi } from 'vitest'
import { Engine } from './engine'
import { carriedIds, carriedKept, isLocal, localFirst, localSpaceId } from './local'
import { MemoryDisk } from './memory-disk'
import { MemoryStore } from './memory-store'
import { recentLog } from '../../platform/src/api'
import { noteOf } from '../test/note-of'
import { listing, testWorld } from '../test/test-world'

const ROOT = '/device/space'
interface Here {
  disk: MemoryDisk
  store: MemoryStore
  engine: Engine
  space: string
  asked: string[]
  launch(): Promise<Engine>
}
async function signedOut(
  files: Record<string, string | Uint8Array> = {},
  carried: ReadonlyMap<string, string> = new Map(),
): Promise<Here> {
  const disk = new MemoryDisk()
  disk.folders.add(ROOT)
  for (const [path, text] of Object.entries(files)) {
    if (typeof text === 'string') await disk.typed(`${ROOT}/${path}`, text)
    else await disk.writeBytes(`${ROOT}/${path}`, text)
  }
  const store = new MemoryStore('here')
  const asked: string[] = []
  const world = testWorld(disk, {
    account: {
      ask: (route) => {
        asked.push(route)
        return Promise.resolve(null)
      },
    },
    list: listing(disk),
  })
  const here: Here = {
    disk,
    store,
    asked,
    space: localSpaceId(Math.random),
    engine: null as unknown as Engine,
    async launch() {
      here.engine = await Engine.start(world, store.open())
      return here.engine
    },
  }
  const engine = await here.launch()
  engine.core.addSpace(here.space, ROOT, 'owner')
  await engine.core.commit()
  const space = engine.core.spaces.get(here.space)
  if (!space) throw new Error('no space')
  expect(await localFirst(engine.core, space, carried)).toBe(true)
  engine.core.firstDone(here.space)
  await engine.core.commit()
  return here
}
function spaceOf(here: Here) {
  const space = here.engine.core.spaces.get(here.space)
  if (!space) throw new Error('no space')
  return space
}
describe('a space used signed out', () => {
  test('is taken up where nothing in it is known, as there is no account it could reach', async () => {
    const here = await signedOut({ 'Plan.md': 'ship it' })
    Object.assign(here.engine.core.world, { drives: true, rootIdentity: () => Promise.resolve('disk') })
    Object.assign(spaceOf(here), { rootId: null })
    await here.disk.remove(`${ROOT}/Plan.md`)
    await here.disk.typed(`${ROOT}/Now.md`, 'other words')
    expect(await here.engine.pass(here.space)).toMatchObject({ stranger: false })
    expect(spaceOf(here).rootId).toBe('disk')
    expect(here.disk.files.get(`${ROOT}/Now.md`)).toBe('other words')
  })
  test('is not finished while an act of the person still waits, and is at the next pass (lxorb/orden-issues#3412)', async () => {
    const here = await signedOut({ 'Plan.md': 'ship it' })
    const { disk } = spaceOf(here)
    let made = 0
    let making = false
    const looks = vi.spyOn(disk, 'here').mockImplementation(async () => {
      if (making) return true
      making = true
      const path = `${ROOT}/New ${String((made += 1))}.md`
      await here.disk.typed(path, 'made meanwhile')
      await here.engine.created(path, false, 'made meanwhile')
      making = false
      return true
    })
    expect(await here.engine.pass(here.space)).toMatchObject({ finished: false })
    looks.mockRestore()
    expect(await here.engine.pass(here.space)).toMatchObject({ finished: true })
  })
  test('is named as no account names one', () => {
    expect(isLocal(localSpaceId(Math.random))).toBe(true)
    expect(isLocal('5f0c1d7e-2b8a-4c1e-9d3f-0a1b2c3d4e5f')).toBe(false)
  })
  test('gives every folder, note and file an id at its first pass, and asks nothing of the network', async () => {
    const here = await signedOut({ 'Plan.md': 'ship it', 'Work/Notes.md': 'eggs' })
    const passed = await here.engine.pass(here.space)
    expect(passed?.finished).toBe(true)
    const space = spaceOf(here)
    const plan = space.knownAt('Plan.md')
    const work = space.knownAt('Work')
    const notes = space.knownAt('Work/Notes.md')
    expect(plan?.seq).not.toBeNull()
    expect(work?.kind).toBe('folder')
    expect(notes?.parent).toBe(work?.id)
    expect(space.outbox).toEqual([])
    expect(here.engine.core.hasPending(plan?.id ?? '')).toBe(false)
    expect((await noteOf(here.engine, notes?.id ?? ''))?.text()).toBe('eggs')
    expect(here.asked).toEqual([])
    expect(here.engine.waiting(here.space)).toBe(false)
    expect(here.disk.files.get(`${ROOT}/Plan.md`)).toBe('ship it')
  })
  test('whose folder could not be listed is not done with its first pass, and nothing is kept of it', async () => {
    const here = await signedOut()
    const { core } = here.engine
    Object.assign(core.world, { list: () => Promise.resolve(null) })
    const commit = vi.spyOn(core, 'commit')
    expect(await localFirst(core, spaceOf(here))).toBe(false)
    expect(commit).not.toHaveBeenCalled()
  })
  test('gives a note that does not read as words an entry without words, and leaves its file as it is', async () => {
    const latin = new Uint8Array([0x23, 0x20, 0xe9, 0x0a])
    const here = await signedOut({ 'Plan.md': 'ship it', 'Latin.md': latin })
    await here.engine.pass(here.space)
    const latinNote = spaceOf(here).knownAt('Latin.md')
    expect(latinNote?.kind).toBe('note')
    expect((await noteOf(here.engine, latinNote?.id ?? ''))?.text()).toBe('')
    expect(here.disk.bytes.get(`${ROOT}/Latin.md`)).toEqual(latin)
  })
  test('keeps an entry its id through a rename and a move, and the disk where they put it', async () => {
    const here = await signedOut({ 'Plan.md': 'ship it', 'Work/Notes.md': 'eggs' })
    await here.engine.pass(here.space)
    const id = spaceOf(here).knownAt('Plan.md')?.id
    await here.engine.moving(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`, () =>
      here.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`),
    )
    await here.engine.moving(`${ROOT}/Work/Plan.md`, `${ROOT}/Work/Ship.md`, () =>
      here.disk.move(`${ROOT}/Work/Plan.md`, `${ROOT}/Work/Ship.md`),
    )
    await here.engine.pass(here.space)
    const space = spaceOf(here)
    expect(space.knownAt('Work/Ship.md')?.id).toBe(id)
    expect(space.entries.get(id ?? '')?.name).toBe('Ship.md')
    expect(space.outbox).toEqual([])
    expect([...here.disk.files.keys()].sort()).toEqual([`${ROOT}/Work/Notes.md`, `${ROOT}/Work/Ship.md`])
  })
  test('confirms what was typed, and keeps it and the ids through a relaunch', async () => {
    const here = await signedOut({ 'Plan.md': 'ship it' })
    await here.engine.pass(here.space)
    const id = spaceOf(here).knownAt('Plan.md')?.id ?? ''
    await here.disk.typed(`${ROOT}/Plan.md`, 'ship it today')
    await here.engine.foreign(`${ROOT}/Plan.md`)
    expect(here.engine.waiting(here.space)).toBe(true)
    await here.engine.pass(here.space)
    expect(here.engine.core.hasPending(id)).toBe(false)
    await here.engine.quit()
    here.engine.stop()
    const again = await here.launch()
    expect(again.core.spaces.get(here.space)?.knownAt('Plan.md')?.id).toBe(id)
    expect((await noteOf(again, id))?.text()).toBe('ship it today')
    await again.pass(here.space)
    expect(here.disk.files.get(`${ROOT}/Plan.md`)).toBe('ship it today')
  })
  test('brings a delete put back under its ids, and deletes nothing else', async () => {
    const here = await signedOut({ 'Work/Notes.md': 'eggs', 'Plan.md': 'ship it' })
    await here.engine.pass(here.space)
    const folder = spaceOf(here).knownAt('Work')?.id
    const note = spaceOf(here).knownAt('Work/Notes.md')?.id
    await here.engine.removing(`${ROOT}/Work`, async () => {
      await here.disk.remove(`${ROOT}/Work`)
      return 'trash-1'
    })
    await here.engine.pass(here.space)
    expect(spaceOf(here).entries.get(note ?? '')?.deleted).toBe(true)
    await here.disk.typed(`${ROOT}/Work/Notes.md`, 'eggs')
    expect(await here.engine.restored(`${ROOT}/Work`, 'trash-1')).toBe(true)
    await here.engine.pass(here.space)
    const space = spaceOf(here)
    expect(space.knownAt('Work')?.id).toBe(folder)
    expect(space.knownAt('Work/Notes.md')?.id).toBe(note)
    expect(space.isLive(note ?? '')).toBe(true)
    expect(here.disk.files.get(`${ROOT}/Work/Notes.md`)).toBe('eggs')
    expect(here.disk.files.get(`${ROOT}/Plan.md`)).toBe('ship it')
    expect(here.asked).toEqual([])
  })
  test('makes a note again where its file is when the rules refuse its making', async () => {
    const here = await signedOut({ 'Work/Notes.md': 'eggs' })
    await here.engine.pass(here.space)
    const work = spaceOf(here).knownAt('Work')?.id ?? ''
    await here.disk.typed(`${ROOT}/Work/Idea.md`, 'words')
    const made = (await here.engine.created(`${ROOT}/Work/Idea.md`, false, 'words')) ?? ''
    const space = spaceOf(here)
    for (const one of space.outbox) {
      if (one.record.t === 'op' && one.record.op.t === 'create' && one.record.op.id === made) {
        space.reword(one, { t: 'op', op: { ...one.record.op, parent: 'nowhere' } })
      }
    }
    const entry = space.entries.get(made)
    if (entry) space.put(entry, { parent: 'nowhere' })
    await here.engine.pass(here.space)
    const idea = spaceOf(here).knownAt('Work/Idea.md')
    expect(idea?.id).not.toBe(made)
    expect(idea?.parent).toBe(work)
    expect(spaceOf(here).isLive(idea?.id ?? '')).toBe(true)
    expect((await noteOf(here.engine, idea?.id ?? ''))?.text()).toBe('words')
    expect(here.disk.files.get(`${ROOT}/Work/Idea.md`)).toBe('words')
    expect(spaceOf(here).outbox).toEqual([])
  })
  test('says once why its store takes nothing, and writes it all down when it does again (lxorb/orden-issues#3256)', async () => {
    const here = await signedOut({ 'Plan.md': 'plan' })
    const said = () => recentLog().filter((line) => line.includes('the disk is full')).length
    const refusing = vi.spyOn(here.engine.core.store, 'write').mockRejectedValue(new Error('the disk is full'))
    for (const words of ['one', 'two', 'three']) {
      await here.disk.typed(`${ROOT}/Plan.md`, words)
      await expect(here.engine.foreign(`${ROOT}/Plan.md`)).rejects.toThrow('the disk is full')
      expect(said()).toBe(1)
    }
    refusing.mockRestore()
    await here.engine.pass(here.space)
    const again = await here.launch()
    expect((await noteOf(again, spaceOf(here).knownAt('Plan.md')?.id ?? ''))?.text()).toBe('three')
  })
  test('keeps the ids an account gave, signing out, and leaves them behind signing in to another', async () => {
    const plan = '5f0c1d7e-2b8a-4c1e-9d3f-0a1b2c3d4e5f'
    const work = '6a1d2e8f-3c9b-4d2f-8e4a-1b2c3d4e5f60'
    const here = await signedOut(
      { 'Plan.md': 'ship it', 'Work/Notes.md': 'eggs' },
      new Map([
        ['plan.md', plan],
        ['work', work],
      ]),
    )
    carriedKept(here.engine.core, new Map([[ROOT, JSON.stringify({ 'Plan.md': plan, Work: work })]]), 'u1')
    await here.engine.core.commit()
    await here.engine.pass(here.space)
    const space = spaceOf(here)
    expect(space.knownAt('Plan.md')?.id).toBe(plan)
    expect(space.knownAt('Work')?.id).toBe(work)
    const notes = space.knownAt('Work/Notes.md')?.id ?? ''
    expect(space.knownAt('Work/Notes.md')?.parent).toBe(work)
    const same = JSON.parse((await carriedIds(here.engine.core.store, isLocal, 'u1')).get(ROOT) ?? '{}')
    expect(same).toEqual({ 'Plan.md': plan, Work: work, 'Work/Notes.md': notes })
    const other = JSON.parse((await carriedIds(here.engine.core.store, isLocal, 'u2')).get(ROOT) ?? '{}')
    expect(other).toEqual({ 'Work/Notes.md': notes })
  })
})
