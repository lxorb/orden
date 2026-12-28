import { providePort, workspaceView } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'

interface World {
  record: unknown
  met: { name: string; root: string }[]
  answer: string | null
  asked: number
  settled: number
  listed: boolean
  lists: () => Promise<void>
  compared: unknown[]
}
const world = vi.hoisted((): World => ({
  record: null,
  met: [],
  answer: null,
  asked: 0,
  settled: 0,
  listed: true,
  lists: () => Promise.resolve(),
  compared: [],
}))
vi.mock('../../accounts/src/account.svelte', () => ({
  account: {
    me: { stands: () => true },
    user: { id: 'me' },
    get spaces() {
      return world.listed ? [{ id: 's1', name: 'Plans', role: 'owner' }] : []
    },
    get listed() {
      return world.listed
    },
    loadSpaces: () => world.lists(),
    forgetWithSession: () => undefined,
    settling: { done: () => (world.settled += 1) },
  },
}))
vi.mock('../../platform/src/stored', () => ({
  stored: () => world.record,
}))
vi.mock('./meeting', () => ({
  meeting: (_me: unknown, local: { name: string }[], remote: { name: string }[] | null) => {
    world.compared = [local.map((one) => one.name), remote?.map((one) => one.name) ?? null]
    return Promise.resolve(world.met)
  },
}))
vi.mock('../../ui-kit/src/prompt.svelte', () => ({
  prompt: {
    choose: () => {
      world.asked += 1
      return Promise.resolve(world.answer)
    },
  },
}))
const SPACES = [
  { id: 'a', name: 'Plans', root: '/Plans' },
  { id: 'b', name: 'Plans 2', root: '/Plans 2' },
]
let spaces = SPACES
const spacesKnown = vi.fn(() => {
  spaces = SPACES
  return Promise.resolve()
})
providePort('workspace.view', {
  ...workspaceView(),
  get spaces() {
    return spaces
  },
  spacesKnown,
})
const { settleLocalNotes } = await import('./settling')
const { forgetHome, meetsByName } = await import('../../left-spaces/src/api')
const PLANS = { name: 'Plans', root: '/Plans' }
const MIRRORS = { '/Plans': { spaceId: 's1', cursor: 3, notes: {} } }
const apart = () => SPACES.filter((one) => !meetsByName(one.root, 'me')).map((one) => one.name)
beforeEach(() => {
  Object.assign(world, { record: null, met: [], answer: null, asked: 0, settled: 0, listed: true })
  spaces = SPACES
  for (const one of SPACES) forgetHome(one.root)
})
describe('signing in', () => {
  test('compares only lists it has: the spaces here once they are known, the account’s once they came (lxorb/orden-issues#3085)', async () => {
    const here = ['Plans', 'Plans 2']
    spaces = []
    world.listed = false
    world.lists = () => {
      world.listed = true
      return Promise.resolve()
    }
    await settleLocalNotes()
    expect(world.compared).toEqual([here, ['Plans']])
    world.listed = false
    world.lists = () => Promise.reject(new Error('offline'))
    spacesKnown.mockRejectedValueOnce(new Error('no list'))
    await settleLocalNotes()
    expect(world.compared).toEqual([here, null])
    expect(world.settled).toBe(2)
  })
  test('asks nothing of a device back with its own account, however it would meet', async () => {
    world.record = { account: 'me', mirrors: MIRRORS }
    world.met = [PLANS]
    await settleLocalNotes()
    expect(world.asked).toBe(0)
    expect(world.settled).toBe(1)
  })
  test('asks nothing where nothing would meet', async () => {
    world.record = { account: 'them', mirrors: MIRRORS }
    await settleLocalNotes()
    expect(world.asked).toBe(0)
    expect(world.settled).toBe(1)
  })
  test('asks about another account’s notes that would meet, and Merge leaves them be', async () => {
    world.record = { account: 'them', mirrors: MIRRORS }
    world.met = [PLANS]
    world.answer = 'merge'
    await settleLocalNotes()
    expect(world.asked).toBe(1)
    expect(apart()).toEqual([])
    expect(world.settled).toBe(1)
  })
  test('Keep separate is kept for each space that would meet, and that space is not asked about again', async () => {
    world.met = [PLANS]
    world.answer = 'apart'
    await settleLocalNotes()
    expect(apart()).toEqual(['Plans'])
    await settleLocalNotes()
    expect(world.compared).toEqual([['Plans 2'], ['Plans']])
  })
  test('closing the question keeps them separate too', async () => {
    world.met = [PLANS]
    await settleLocalNotes()
    expect(world.asked).toBe(1)
    expect(apart()).toEqual(['Plans'])
    expect(world.settled).toBe(1)
  })
})
