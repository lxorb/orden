import { describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { leaveSpaces } from '../../left-spaces/src/api'
import { form, type FreshDevice, freshDevice, restarted } from '../test/sim-device'
import { bytesOf } from '../test/test-world'
import { dropLeft, hearUnheard, ownRoots, sentRoots } from './left'
import { firstPass } from './migrate'

const papers = vi.hoisted(() => ({ taken: '' }))
vi.mock('./papers-carrying', () => ({
  paperTaken: (id: string, bytes: Uint8Array) =>
    Promise.resolve(papers.taken === `${id} ${new TextDecoder().decode(bytes)}`),
}))
describe('a space signed out of (#2252)', () => {
  function shown(roots: readonly string[], dropped: string[] = [], rows: () => Iterable<string> = () => []) {
    return providePort('sync.workspace', {
      spaces: roots.map((root, at) => ({ id: `w${String(at)}`, root, name: root })),
      lookSpace: () => Promise.resolve([...rows()].map((path) => [path, 't'])),
      dropSpace: (root: string) => Promise.resolve(dropped.push(root) > 0 ? () => Promise.resolve() : null),
    } as never)
  }
  async function sentSpace(beside: readonly string[] = []) {
    const { engine, disk, space } = await freshDevice(new ReferenceAccount(new Clock(), SEEDED), 'alice-device')
    expect(await firstPass(engine.core, space(), null)).toBe(true)
    await engine.pass('sim')
    const { root } = space().row
    const dropped: string[] = []
    const hidden = shown([root], dropped, () => [...disk.files.keys(), ...beside.map((path) => `${root}/${path}`)])
    const sent = () => sentRoots(engine, [root], () => Promise.resolve(true))
    return { engine, disk, root, dropped, hidden, sent, goes: async () => (await sent()).has(root) }
  }
  test('that sign-out could not drop, the workspace holding it no more, keeps the mark of the account that left it', async () => {
    leaveSpaces('alice', ['/s/Work'])
    const dropped: string[] = []
    const hidden = shown([], dropped)
    await dropLeft('alice', new Map([['/s/Work', []]]))
    expect(dropped).toEqual(['/s/Work'])
    hidden()
    const back = shown(['/s/Work'])
    expect(ownRoots('bob')).toEqual([])
    expect(ownRoots('alice')).toEqual(['/s/Work'])
    back()
  })
  test.each([
    ['dropped', true, ['/s/B']],
    ['not dropped', false, ['/s/A', '/s/B']],
  ])(
    '%s: the record left for the next sign-in names only what is still here, at every step',
    async (_said, drops, left) => {
      const mirrors = Object.fromEntries(['/s/A', '/s/B'].map((root) => [root, { spaceId: root, notes: {} }]))
      localStorage.setItem('orden:left-record', JSON.stringify({ account: 'alice', mirrors }))
      const named = () => {
        const kept = JSON.parse(localStorage.getItem('orden:left-record') ?? '{}') as { mirrors: object }
        return Object.keys(kept.mirrors).sort()
      }
      let during: string[] = []
      const here = providePort('sync.workspace', {
        spaces: [],
        dropSpace: () => {
          during = named()
          return Promise.resolve(drops ? () => Promise.resolve() : null)
        },
      } as never)
      await dropLeft('alice', new Map([['/s/A', []]]))
      expect([during, named()]).toEqual([['/s/B'], left])
      here()
    },
  )
  test('with a file or words sync never heard of stays on this device, and they are sent', async () => {
    const { engine, disk, root, hidden, goes } = await sentSpace()
    expect(await goes()).toBe(true)
    await disk.typed(`${root}/Unheard.md`, 'Nobody told sync\n')
    expect(await goes()).toBe(false)
    await engine.pass('sim')
    expect(await goes()).toBe(true)
    await disk.typed(`${root}/Unheard.md`, 'Nobody told sync\nof this line either\n')
    expect(await goes()).toBe(false)
    await engine.pass('sim')
    expect(await goes()).toBe(true)
    hidden()
  })
  test.each([
    [true, 'Empty/.keep'],
    [false, 'Paper.pdf.highlights.json'],
    [false, 'letter.docx'],
    [false, '.hidden/Plan.md'],
    [false, `assets/${'a'.repeat(64)}.png`],
  ])('goes %s when this browser also keeps %s, which sync does not list', async (gone, path) => {
    const { hidden, goes } = await sentSpace([path])
    expect(await goes()).toBe(gone)
    hidden()
  })
  test('goes with the PDF of a page note once the account has that very PDF', async () => {
    const { engine, disk, root, hidden, goes } = await sentSpace(['Scan.pages.pdf'])
    await disk.typed(`${root}/Scan.pages`, '{"nodes":[],"edges":[]}')
    await disk.writeBytes(`${root}/Scan.pages.pdf`, new TextEncoder().encode('%PDF'))
    engine.core.world.blobs = bytesOf(disk)
    await engine.foreign(`${root}/Scan.pages`)
    await engine.pass('sim')
    expect(await goes()).toBe(false)
    papers.taken = `${engine.entryAt(`${root}/Scan.pages`)?.id ?? ''} %PDF`
    expect(await goes()).toBe(true)
    hidden()
  })
  test('takes along what was deleted in it only where the account took those very words', async () => {
    const { engine, disk, root, hidden, sent } = await sentSpace()
    const binned = async (name: string, words: string) => {
      await disk.remove(`${root}/${name}`)
      await engine.removed(`${root}/${name}`)
      await disk.typed(`/.trash/${name}`, words)
    }
    const plan = disk.files.get(`${root}/Plan.md`) ?? ''
    await disk.typed(`${root}/Mine.md`, 'Deleted before it went up\n')
    await engine.foreign(`${root}/Mine.md`)
    await binned('Mine.md', 'Deleted before it went up\n')
    await binned('Plan.md', plan)
    await disk.typed('/.trash/Idea.md', 'A draft that was closed\n')
    await engine.pass('sim')
    const gone = () => sent().then((all) => all.get(root)?.map(([path]) => path))
    expect(await gone()).toEqual([`${root}/Ideas.md`, '/.trash/Plan.md'])
    await disk.typed('/.trash/Plan.md', `${plan}one more line\n`)
    expect(await gone()).toEqual([`${root}/Ideas.md`])
    hidden()
  })
  test('with words not yet sent stays on this device as the leaving account’s, and is no other account’s', async () => {
    const { engine, disk, root, dropped, hidden, sent, goes } = await sentSpace()
    expect(await goes()).toBe(true)
    await disk.typed(`${root}/Plan.md`, 'Written before signing out mk961z\n')
    await engine.foreign(`${root}/Plan.md`)
    leaveSpaces('alice', [root])
    await dropLeft('alice', await sent())
    expect(dropped).toEqual([])
    expect(ownRoots('bob')).toEqual([])
    expect(ownRoots('alice')).toEqual([root])
    hidden()
  })
})
const [ROOT, PLAN] = ['/fresh/here', '/fresh/here/Plan.md']
async function listedOnly() {
  const account = new ReferenceAccount(new Clock(), [])
  const there = await freshDevice(account, 'there', { 'Plan.md': 'words' })
  form.few = true
  const here = await freshDevice(account, 'here')
  form.few = false
  for (const one of [there, here]) {
    expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await one.engine.pass('sim')
  }
  expect(here.engine.awayFiles().map((one) => one.path)).toEqual([PLAN])
  return { account, there, here, disk: here.disk }
}
test.each(['mine', 'words'])(
  'a file of no note at the name of a listed one, "%s", is taken up at the next start, and can be deleted (lxorb/orden-issues#3068)',
  async (words) => {
    const { account, there, here, disk } = await listedOnly()
    await disk.typed(PLAN, words)
    const engine = await restarted(here, here.engine)
    const goes = (path: string) => engine.removing(path, () => disk.remove(path))
    await expect(goes(PLAN)).rejects.toThrow('changed since it was read')
    await hearUnheard(engine)
    const [file = ''] = disk.files.keys()
    expect(engine.heldAt(file)).toBeTruthy()
    expect(disk.files.get(file)).toBe(words)
    await goes(file)
    expect(disk.files.size).toBe(0)
    for (const one of [engine, there.engine, engine]) await one.pass('sim')
    expect(Object.values((await account.view()).texts)).toEqual(['words'])
    expect([...there.disk.files.values()]).toEqual(['words'])
  },
)
test('a file of no note renamed away from the name of a listed one becomes a note, and the listed one keeps its name (lxorb/orden-issues#3068)', async () => {
  const { account, there, here, disk } = await listedOnly()
  await disk.typed('/fresh/here/Mine.md', 'mine')
  await here.engine.moved(PLAN, '/fresh/here/Mine.md')
  for (const one of [here, there, here]) await one.engine.pass('sim')
  const names = [...account.tree.entries.values()].filter((one) => !one.deleted).map((one) => one.name)
  expect(names.sort()).toEqual(['Mine.md', 'Plan.md'])
  expect(here.engine.heldAt('/fresh/here/Mine.md')).toBeTruthy()
})
test.each<[string, (engine: FreshDevice['engine']) => Promise<unknown>]>([
  ['the next start', hearUnheard],
  ['signing out', (engine) => sentRoots(engine, [ROOT], () => Promise.resolve(true))],
])(
  'a file still to be let go after a crash makes no second note at %s, though another device wrote meanwhile (lxorb/orden-issues#3068)',
  async (_, hears) => {
    const { account, there, here, disk } = await listedOnly()
    expect(await here.engine.fetch(PLAN)).toBe(true)
    await here.engine.pass('sim')
    const drop = (path: string) => disk.remove(path)
    await expect(here.engine.trim(0, { drop: () => Promise.reject(new Error('closed')) })).rejects.toThrow('closed')
    expect([...disk.files.keys()]).toEqual([PLAN])
    await there.disk.typed('/fresh/there/Plan.md', 'other words')
    await there.engine.foreign('/fresh/there/Plan.md')
    await there.engine.pass('sim')
    const engine = await restarted(here, here.engine)
    await engine.pass('sim')
    const lookSpace = vi.fn(() => Promise.resolve([[PLAN, 't']]))
    const hidden = providePort('sync.workspace', { spaces: [], lookSpace } as never)
    await hears(engine)
    hidden()
    await engine.trim(1e9, { drop })
    for (const one of [engine, there.engine, engine]) await one.pass('sim')
    expect(Object.values((await account.view()).texts)).toEqual(['other words'])
    expect(disk.files.size).toBe(0)
  },
)
async function letGoCut() {
  const { account, there, here, disk } = await listedOnly()
  expect(await here.engine.fetch(PLAN)).toBe(true)
  await here.engine.pass('sim')
  await expect(here.engine.trim(0, { drop: () => Promise.reject(new Error('closed')) })).rejects.toThrow('closed')
  const engine = await restarted(here, here.engine)
  const space = engine.core.spaces.get('sim')
  if (!space) throw new Error('no space')
  return { account, there, disk, engine, space }
}
test.each<[string, (cut: Awaited<ReturnType<typeof letGoCut>>) => Promise<unknown>, string[]]>([
  ['at once', () => Promise.resolve(), ['new words', 'words']],
  [
    'after the note was fetched and deleted',
    async ({ engine, disk }) => {
      expect(await engine.fetch(PLAN)).toBe(true)
      await engine.removing(PLAN, () => disk.remove(PLAN))
      await engine.pass('sim')
    },
    ['new words'],
  ],
  [
    'after the browser came to keep every note and deleted it',
    async ({ engine, disk, space }) => {
      space.keeps({ refused: true })
      for (let n = 0; n < 3; n += 1) await engine.pass('sim')
      await engine.removing(PLAN, () => disk.remove(PLAN))
      await engine.pass('sim')
    },
    ['new words'],
  ],
])(
  'new words at the place of a file still to be let go are kept and sent, written %s (lxorb/orden-issues#3068)',
  async (_, before, left) => {
    const cut = await letGoCut()
    const { account, there, disk, engine, space } = cut
    await before(cut)
    await disk.typed(PLAN, 'new words')
    await engine.foreign(PLAN)
    await engine.trim(1e9, { drop: (path) => disk.remove(path) })
    for (let n = 0; n < 3; n += 1) for (const one of [engine, there.engine]) await one.pass('sim')
    const live = Object.values((await account.view()).texts).sort()
    expect(live).toEqual(left)
    expect([...disk.files.values()]).toContain('new words')
    for (const path of disk.files.keys()) expect(engine.heldAt(path)).toBeTruthy()
    expect(space.keeping.going.size).toBe(0)
  },
)
test('a file the browser is letting go of is left to it by a pass (lxorb/orden-issues#3304)', async () => {
  const { here, disk } = await listedOnly()
  expect(await here.engine.fetch(PLAN)).toBe(true)
  await here.engine.pass('sim')
  const drop = vi.fn(async (path: string) => {
    await here.engine.pass('sim')
    expect(disk.files.has(path)).toBe(true)
    await disk.remove(path)
  })
  expect(await here.engine.trim(0, { drop })).toBe(1)
  expect(drop).toHaveBeenCalledOnce()
})
test('words nobody told of at the place of a file still to be let go are not dropped with it (lxorb/orden-issues#3068)', async () => {
  const { disk, engine } = await letGoCut()
  await disk.typed(PLAN, 'new words')
  const drop = vi.fn((path: string) => disk.remove(path))
  await engine.trim(1e9, { drop })
  expect(drop).not.toHaveBeenCalled()
  expect(disk.files.get(PLAN)).toBe('new words')
})
test('a file another window took away and has not told of is not let go, so its deletion reaches the account (lxorb/orden-issues#3179)', async () => {
  const { account, there, here, disk } = await listedOnly()
  const { engine } = here
  expect(await engine.fetch(PLAN)).toBe(true)
  await engine.pass('sim')
  Object.assign(here.world, { left: (path: string) => Promise.resolve(path === PLAN) })
  await disk.remove(PLAN)
  expect(await engine.trim(0, { drop: (path) => disk.remove(path) })).toBe(0)
  expect(engine.heldAt(PLAN)).not.toBeNull()
  await engine.removed(PLAN)
  for (const one of [engine, there.engine, engine]) await one.pass('sim')
  expect(Object.values((await account.view()).texts)).toEqual([])
  expect([...there.disk.files.keys()]).toEqual([])
})
