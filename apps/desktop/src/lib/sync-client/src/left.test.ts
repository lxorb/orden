import { describe, expect, test } from 'vitest'
import { providePort } from '@orden/contracts'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { leaveSpaces } from '../../left-spaces/src/api'
import { freshDevice } from '../test/sim-device'
import { dropLeft, ownRoots, sentRoots } from './left'
import { firstPass } from './migrate'

describe('a space signed out of (#2252)', () => {
  function shown(roots: readonly string[], dropped: string[] = [], rows: () => Iterable<string> = () => []) {
    return providePort('sync.workspace', {
      spaces: roots.map((root, at) => ({ id: `w${String(at)}`, root, name: root })),
      lookSpace: () => Promise.resolve([...rows()].map((path) => [path, 't'])),
      dropSpace: (root: string) => Promise.resolve(dropped.push(root) > 0),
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
    await dropLeft(new Map([['/s/Work', []]]))
    expect(dropped).toEqual(['/s/Work'])
    hidden()
    const back = shown(['/s/Work'])
    expect(ownRoots('bob')).toEqual([])
    expect(ownRoots('alice')).toEqual(['/s/Work'])
    back()
  })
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
  test('with words not yet sent stays on this device as the leaving account’s, and is no other account’s', async () => {
    const { engine, disk, root, dropped, hidden, sent, goes } = await sentSpace()
    expect(await goes()).toBe(true)
    await disk.typed(`${root}/Plan.md`, 'Written before signing out mk961z\n')
    await engine.foreign(`${root}/Plan.md`)
    leaveSpaces('alice', [root])
    await dropLeft(await sent())
    expect(dropped).toEqual([])
    expect(ownRoots('bob')).toEqual([])
    expect(ownRoots('alice')).toEqual([root])
    hidden()
  })
})
