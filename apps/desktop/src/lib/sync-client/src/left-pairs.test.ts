import { describe, expect, test } from 'vitest'
import type { LeftSpace } from '../../sync-left/src/api'
import { pairsLeft } from './left-pairs'

const left = (root: string, spaceId: string): Record<string, LeftSpace> => ({
  [root]: { spaceId, root, cursor: 3, shared: false, notes: {} },
})
const LEFT = { ...left('/Notes', 'mine'), ...left('/Shared-R', 'theirs'), ...left('/Gone', 'gone') }
const remote = [
  { id: 'mine', role: 'owner' },
  { id: 'theirs', role: 'read' },
]
describe('the folders a sign-out left paired, for a store that paired none', () => {
  test('are taken as they are, a shared space with its own folder and role', () => {
    expect(pairsLeft(LEFT, ['/Notes', '/Shared-R'], remote, [])).toEqual([
      { root: '/Notes', spaceId: 'mine', role: 'owner' },
      { root: '/Shared-R', spaceId: 'theirs', role: 'read' },
    ])
  })
  test('leave out a space the account no longer has and a folder no longer here', () => {
    expect(pairsLeft(LEFT, ['/Notes', '/Gone'], remote, [])).toEqual([
      { root: '/Notes', spaceId: 'mine', role: 'owner' },
    ])
  })
  test('never pair a folder or a space the store already paired', () => {
    expect(
      pairsLeft(LEFT, ['/Notes', '/Shared-R'], remote, [
        { root: '/Notes', spaceId: 'other' },
        { root: '/Elsewhere', spaceId: 'theirs' },
      ]),
    ).toEqual([])
  })
})
describe('a folder left under another spelling', () => {
  const spelled = left('/Cafe\u0301', 'mine')
  test('is paired under the spelling this device gives it', () => {
    expect(pairsLeft(spelled, ['/Caf\u00e9'], remote, [])).toEqual([
      { root: '/Caf\u00e9', spaceId: 'mine', role: 'owner' },
    ])
  })
  test('is not paired again when the store holds it under the other spelling', () => {
    expect(pairsLeft(spelled, ['/Caf\u00e9'], remote, [{ root: '/Cafe\u0301', spaceId: 'other' }])).toEqual([])
  })
})
