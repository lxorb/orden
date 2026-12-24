import { describe, expect, test } from 'vitest'
import { providePort } from '@orden/contracts'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { leaveSpaces } from '../../left-spaces/src/api'
import { freshDevice } from '../test/sim-device'
import { dropLeft, ownRoots, unsentRoots } from './left'
import { firstPass } from './migrate'

describe('a space signed out of (#2252)', () => {
  function shown(roots: readonly string[], dropped: string[] = []) {
    return providePort('sync.workspace', {
      spaces: roots.map((root, at) => ({ id: `w${String(at)}`, root, name: root })),
      dropSpace: (root: string) => Promise.resolve(dropped.push(root) > 0),
    } as never)
  }
  test('that sign-out could not drop, the workspace holding it no more, keeps the mark of the account that left it', async () => {
    leaveSpaces('alice', ['/s/Work'])
    const dropped: string[] = []
    const hidden = shown([], dropped)
    await dropLeft(new Map([['/s/Work', '']]))
    expect(dropped).toEqual(['/s/Work'])
    hidden()
    const back = shown(['/s/Work'])
    expect(ownRoots('bob')).toEqual([])
    expect(ownRoots('alice')).toEqual(['/s/Work'])
    back()
  })
  test('with a file or words sync never heard of stays on this device, and they are sent', async () => {
    const here = await freshDevice(new ReferenceAccount(new Clock(), SEEDED), 'alice-device')
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    const root = here.space().row.root
    const done = () => Promise.resolve(true)
    expect(await unsentRoots(here.engine, [root], done)).toEqual([])
    await here.disk.typed(`${root}/Unheard.md`, 'Nobody told sync\n')
    expect(await unsentRoots(here.engine, [root], done)).toEqual([root])
    await here.engine.pass('sim')
    expect(await unsentRoots(here.engine, [root], done)).toEqual([])
    await here.disk.typed(`${root}/Unheard.md`, 'Nobody told sync\nof this line either\n')
    expect(await unsentRoots(here.engine, [root], done)).toEqual([root])
    await here.engine.pass('sim')
    expect(await unsentRoots(here.engine, [root], done)).toEqual([])
  })
  test('with words not yet sent stays on this device as the leaving account’s, and is no other account’s', async () => {
    const here = await freshDevice(new ReferenceAccount(new Clock(), SEEDED), 'alice-device')
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    const root = here.space().row.root
    const done = () => Promise.resolve(true)
    expect(await unsentRoots(here.engine, [root], done)).toEqual([])
    await here.disk.typed(`${root}/Plan.md`, 'Written before signing out mk961z\n')
    await here.engine.foreign(`${root}/Plan.md`)
    const unsent = await unsentRoots(here.engine, [root], done)
    expect(unsent).toEqual([root])
    leaveSpaces('alice', [root])
    const dropped: string[] = []
    const listed = shown([root], dropped)
    await dropLeft(new Map([root].filter((one) => !unsent.includes(one)).map((one) => [one, ''])))
    expect(dropped).toEqual([])
    expect(ownRoots('bob')).toEqual([])
    expect(ownRoots('alice')).toEqual([root])
    listed()
  })
})
