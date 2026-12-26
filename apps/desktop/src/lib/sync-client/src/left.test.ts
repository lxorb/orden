import { describe, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { leaveSpaces } from '../../left-spaces/src/api'
import { freshDevice } from '../test/sim-device'
import { bytesOf } from '../test/test-world'
import { dropLeft, ownRoots, sentRoots } from './left'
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
      localStorage.setItem('orden:mirrors', JSON.stringify({ account: 'alice', mirrors }))
      const named = () => {
        const kept = JSON.parse(localStorage.getItem('orden:mirrors') ?? '{}') as { mirrors: object }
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
