import { describe, expect, test } from 'vitest'
import { type Device, engineSpace, kit } from './engine-kit'
import { call } from './harness'

type Bytes = Uint8Array<ArrayBuffer>
type Calls = Record<string, (...args: unknown[]) => Promise<unknown>>
interface Row {
  local_path: string
  deleted: boolean
}
interface Inside {
  store: object
  world: { blobs: object; account: object; digest(text: string): Promise<string> }
  spaces: Map<string, { entries: Map<string, Row> }>
}
const picture = (seed: number): Bytes =>
  new Uint8Array(Array.from({ length: 4096 }, (_, at) => (at * seed + 200) % 251))
const OLD = picture(3)
const THEIRS = picture(5)
const MINE = picture(7)
const SAVED = picture(9)
const { at, device, passed } = engineSpace()
const full = (one: Device, path: string) => `${one.root}/${path}`
const holds = (one: Device, bytes: Bytes) => [...one.disk.bytes.values()].some((held) => String(held) === String(bytes))
const inside = (one: Device) => one.engine.core as unknown as Inside
function binnedFolders(one: Device, justSaved: () => boolean): () => boolean {
  let saved = false
  const disk = one.disk as unknown as Calls
  const real = disk.remove!
  disk.remove = async (...args) => {
    if (args[1] === 'folder' && justSaved()) saved ||= holds(one, SAVED)
    return await real.apply(disk, args)
  }
  return () => saved
}
function between(one: Device, step: () => Promise<void> | void): () => void {
  const core = inside(one)
  const seams: [object, string[]][] = [
    [one.disk, ['look', 'exists', 'readBytes', 'writeBytes', 'remove', 'rmdir', 'move', 'mkdir']],
    [core.world.blobs, ['up', 'down', 'replace']],
    [core.world.account, ['ask']],
    [core.store, ['write']],
  ]
  const undo = seams.flatMap(([owner, names]) =>
    names.map((name) => {
      const calls = owner as Calls
      const real = calls[name]!
      calls[name] = async (...args) => {
        await step()
        return await real.apply(owner, args)
      }
      return () => (calls[name] = real)
    }),
  )
  return () => {
    for (const one of undo) one()
  }
}
async function replaced(one: Device, path: string, bytes: Bytes) {
  await one.disk.writeBytes(full(one, path), bytes)
  await one.engine.foreign(full(one, path))
}
async function told(one: Device, path: string) {
  const rows = [...(inside(one).spaces.get(at.space)?.entries.values() ?? [])]
  const known = rows.some((row) => row.local_path.toLowerCase() === path.toLowerCase())
  if (known) await one.engine.foreign(full(one, path))
  else await one.engine.created(full(one, path), false)
}
async function scanned(one: Device) {
  const rows = [...(inside(one).spaces.get(at.space)?.entries.values() ?? [])]
  for (const path of one.disk.bytes.keys()) await told(one, path.slice(one.root.length + 1))
  for (const row of rows) {
    if (!row.local_path || row.deleted || (await one.disk.exists(full(one, row.local_path)))) continue
    await one.engine.removed(full(one, row.local_path))
  }
}
async function pair() {
  at.space = (await call(at.env, '/v1/spaces', { token: at.token, body: { name: 'Pictures' } })).json.space.id
  const there = await device('laptop', { 'photo.png': OLD, 'Trip/photo.png': picture(11) })
  const here = await device('phone')
  await passed(there, here)
  return { there, here }
}
type Pair = Awaited<ReturnType<typeof pair>>
async function asked({ there, here }: Pair) {
  await replaced(there, 'photo.png', THEIRS)
  await there.engine.pass(at.space)
  await replaced(here, 'photo.png', MINE)
  await here.engine.pass(at.space)
  expect(here.engine.held.notes).toHaveLength(1)
}
const answers = (answer: string) => async (here: Device) => {
  await here.engine.held.answer(here.engine.held.notes[0]?.id ?? '', answer)
  await here.engine.pass(at.space)
}
const passes = async (here: Device) => {
  await here.engine.pass(at.space)
}
interface Way {
  name: string
  saves?: string
  first: (pair: Pair) => Promise<void>
  then: (here: Device) => Promise<void>
  ends: Bytes[]
}
const makes = async ({ there }: Pair) => {
  await there.disk.writeBytes(full(there, 'new.png'), THEIRS)
  await there.engine.created(full(there, 'new.png'), false)
  await there.engine.pass(at.space)
}
const WAYS: Way[] = [
  {
    name: 'a changed picture comes down',
    first: async ({ there }) => {
      await replaced(there, 'photo.png', THEIRS)
      await there.engine.pass(at.space)
    },
    then: passes,
    ends: [THEIRS],
  },
  { name: 'a new picture comes down', saves: 'new.png', first: makes, then: passes, ends: [OLD, THEIRS] },
  {
    name: 'a new picture comes down beside another spelling of its name',
    saves: 'NEW.png',
    first: makes,
    then: passes,
    ends: [OLD, THEIRS],
  },
  {
    name: 'a picture changed here goes up',
    first: async ({ here }) => await replaced(here, 'photo.png', MINE),
    then: passes,
    ends: [MINE],
  },
  {
    name: 'a delete comes from the other device',
    first: async ({ there }) => {
      there.disk.bytes.delete(full(there, 'photo.png'))
      await there.engine.removed(full(there, 'photo.png'))
      await there.engine.pass(at.space)
    },
    then: passes,
    ends: [],
  },
  {
    name: 'a delete of its folder comes from the other device',
    saves: 'Trip/photo.png',
    first: async ({ there }) => {
      await there.disk.remove(full(there, 'Trip'))
      await there.engine.removed(full(there, 'Trip'))
      await there.engine.pass(at.space)
    },
    then: passes,
    ends: [OLD],
  },
  { name: 'the other version is chosen', first: asked, then: answers('theirs'), ends: [THEIRS] },
  { name: 'both versions are chosen', first: asked, then: answers('both'), ends: [THEIRS, MINE] },
  { name: 'the version here is chosen', first: asked, then: answers('mine'), ends: [MINE] },
]
describe.each(WAYS)('while $name', ({ saves = 'photo.png', first, then, ends }) => {
  test('a picture another program saves at any step stays on this device or goes to Recently deleted with its folder (lxorb/orden-issues#2376, lxorb/orden-issues#2345)', async () => {
    const lost: string[] = []
    for (let when = 1; ; when += 1) {
      const both = await pair()
      const { there, here } = both
      await first(both)
      let step = 0
      let hearing: Promise<void> | undefined
      const write = here.disk.writeBytes.bind(here.disk)
      const binned = binnedFolders(here, () => step - when <= 1)
      const undo = between(here, async () => {
        step += 1
        if (step !== when) return
        await write(full(here, saves), SAVED)
        hearing = told(here, saves)
      })
      await then(here)
      undo()
      if (step < when) break
      await hearing
      await passed(here, there, here)
      if (binned()) continue
      if (!holds(here, SAVED)) lost.push(`${String(when)}: gone here`)
      else if (!here.engine.held.notes.length && !holds(there, SAVED)) lost.push(`${String(when)}: never sent`)
    }
    expect(lost).toEqual([])
  }, 120_000)
  test('a crash at any step loses no picture on either device', async () => {
    const lost: string[] = []
    for (let when = 1; ; when += 1) {
      const both = await pair()
      const { there, here } = both
      await first(both)
      let step = 0
      const undo = between(here, () => {
        step += 1
        if (step >= when) throw new Error('crashed')
      })
      await then(here).catch(() => undefined)
      undo()
      if (step < when) break
      const { Engine } = await kit()
      here.engine = await Engine.start(here.engine.core.world, here.store.open())
      await scanned(here)
      await passed(here, there, here)
      if (here.engine.held.notes.length) {
        await then(here)
        await passed(here, there, here)
      }
      for (const one of [here, there]) {
        for (const bytes of ends) if (!holds(one, bytes)) lost.push(`${String(when)}: ${String(bytes[1])}`)
      }
    }
    expect(lost).toEqual([])
  }, 120_000)
})
test('a picture grown too large to sync goes to Recently deleted when the other device deletes it (lxorb/orden-issues#2376)', async () => {
  const { there, here } = await pair()
  await replaced(here, 'photo.png', SAVED)
  Object.assign(inside(here).world.blobs, { size: () => Promise.resolve(70 * 1024 * 1024) })
  await here.engine.pass(at.space)
  await there.disk.remove(full(there, 'photo.png'))
  await there.engine.removed(full(there, 'photo.png'))
  await there.engine.pass(at.space)
  await passed(here)
  expect(await here.disk.exists(full(here, 'photo.png'))).toBe(false)
})
test('words another program writes to a note just before a delete from another device takes it go up first, so the deleted note holds them (lxorb/orden-issues#2345)', async () => {
  const there = await device('laptop', { 'Plan.md': 'one\n' })
  const here = await device('phone')
  await passed(there, here)
  await there.disk.remove(full(there, 'Plan.md'))
  await there.engine.removed(full(there, 'Plan.md'))
  await there.engine.pass(at.space)
  const words = 'one\nwritten elsewhere\n'
  await here.disk.typed(full(here, 'Plan.md'), words)
  await passed(here)
  const hash = await inside(here).world.digest(words)
  const held = at.env.db.prepare("select deleted, hash from notes where path = 'Plan.md'").all()
  expect(held).toEqual([{ deleted: 1, hash }])
  expect(await here.disk.exists(full(here, 'Plan.md'))).toBe(false)
})
