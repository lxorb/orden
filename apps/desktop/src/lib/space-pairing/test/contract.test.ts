import type { SyncPairing } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'

interface Space {
  id: string
  name: string
  root: string
}
const world = vi.hoisted(() => ({
  local: [] as Space[],
  remote: [] as { id: string; name: string; role: string; icon?: string }[],
  made: [] as string[],
  remembered: 0,
  order: [] as string[],
  deleted: [] as string[],
  homes: new Map<string, string>(),
  stuck: false,
  binned: [] as string[],
  holder: 'u1',
  adopted: [] as [string, string][],
}))
vi.mock('../../accounts/src/api', () => ({
  account: {
    user: { id: 'u1' },
    get spaces() {
      return world.remote
    },
    space: (id: string) => world.remote.find((one) => one.id === id),
    get deletedSpaces() {
      return world.deleted
    },
    lockedSpaces: [],
    loadSpaces: () => Promise.resolve(),
  },
  api: {
    createSpace: (_token: string, name: string) => {
      world.made.push(name)
      return Promise.resolve({ space: { id: `r-${name}`, name } })
    },
    setSpaceIcon: () => Promise.resolve(),
  },
}))
vi.mock('../../left-spaces/src/api', () => ({
  askedOf: () => undefined,
  keepAsked: () => undefined,
  forgetHome: (root: string) => void world.homes.delete(root),
  homeOf: (root: string) => world.homes.get(root) ?? null,
  meetsByName: () => true,
  keepHomes: () => undefined,
  leaveSpaces: () => undefined,
  leftByAnother: () => false,
}))
vi.mock('../../seeded/src/api', () => ({
  seedSpaceRoot: () => null,
  forgetSeedSpace: () => undefined,
}))
vi.mock('../../agents-seed/src/api', () => ({ isUntouchedAgents: () => false }))
vi.mock('../../sharing/src/api', () => ({
  rememberRoles: () => {
    world.remembered += 1
  },
}))
vi.mock('../../protect/src/api', () => ({ pulled: () => Promise.resolve() }))
vi.mock('../../space-owed/src/api', () => ({
  holder: () => world.holder,
  endsOwed: () => new Set(),
  iconSent: () => Promise.resolve(false),
  orderSent: () => Promise.resolve(false),
  settleEnds: () => Promise.resolve(),
  settleNames: () => Promise.resolve(),
}))
vi.mock('../../platform/src/api', () => ({
  samePath: (one: string, other: string) => one === other,
  nameOf: (path: string) => path.slice(1),
  invoke: () => Promise.reject(new Error('no disk')),
  isNative: true,
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    restored: true,
    get spaces() {
      return world.local
    },
    spacesKnown: () => Promise.resolve(),
    loadSpaces: () => Promise.resolve(),
    deleteSpace: (id: string, keep: boolean) => {
      if (world.stuck || !keep) return Promise.resolve()
      world.binned.push(id)
      world.local = world.local.filter((one) => one.id !== id)
      return Promise.resolve()
    },
    renameSpace: async (id: string, name: string, refuse: (error: unknown) => null) => {
      if (world.stuck) await Promise.reject(new Error('in use')).catch(refuse)
      const one = world.local.find((space) => space.id === id)
      const home = one && world.homes.get(one.root)
      if (home) world.homes.delete(one.root)
      if (home) world.homes.set(`/${name}`, home)
      if (one) Object.assign(one, { name, root: `/${name}` })
    },
    adoptSpace: (name: string) => {
      world.local.push({ id: name, name, root: `/${name}` })
      return Promise.resolve(`/${name}`)
    },
    applyIcon: () => null,
    bookmarks: {
      adopt: (root: string, _theirs: unknown, who: string) => {
        world.adopted.push([root, who])
        return Promise.resolve()
      },
    },
    applySpaceOrder: (roots: string[]) => {
      world.order = roots
    },
  },
}))
const { pairSpaces, placedApart } = await import('../src/api')
function engine() {
  const pairs = new Map<string, { spaceId: string; shared: boolean }>()
  const pairing: SyncPairing = {
    pairs: () => [...pairs].map(([root, one]) => ({ root, ...one })),
    pair: (root, spaceId, shared) => void pairs.set(root, { spaceId, shared }),
    unpair: (root) => void pairs.delete(root),
    share: (root, shared) => {
      const one = pairs.get(root)
      if (one) pairs.set(root, { ...one, shared })
    },
  }
  return { pairing, pairs }
}
beforeEach(() => {
  world.local = []
  world.remote = []
  world.made = []
  world.remembered = 0
  world.order = []
  world.deleted = []
  world.homes = new Map()
  world.stuck = false
  world.binned = []
  world.holder = 'u1'
  world.adopted = []
})
describe('pairing the spaces on this device with the account s', () => {
  test('brings a space of the account onto the device and pairs it', async () => {
    world.remote = [{ id: 'r1', name: 'Work', role: 'owner' }]
    const { pairing, pairs } = engine()
    await pairSpaces('t', pairing)
    expect(world.local.map((one) => one.root)).toEqual(['/Work'])
    expect([...pairs]).toEqual([['/Work', { spaceId: 'r1', shared: false }]])
    expect(world.order).toEqual(['/Work'])
    expect(world.remembered).toBe(1)
  })
  test('makes a space the account lacks on the server and pairs it', async () => {
    world.local = [{ id: 'n', name: 'Notes', root: '/Notes' }]
    const { pairing, pairs } = engine()
    await pairSpaces('t', pairing)
    expect(world.made).toEqual(['Notes'])
    expect([...pairs]).toEqual([['/Notes', { spaceId: 'r-Notes', shared: false }]])
  })
  test('pairs a space of the same name instead of making a second', async () => {
    world.local = [{ id: 'n', name: 'Notes', root: '/Notes' }]
    world.remote = [{ id: 'r1', name: 'Notes', role: 'owner' }]
    const { pairing, pairs } = engine()
    await pairSpaces('t', pairing)
    expect(world.made).toEqual([])
    expect([...pairs]).toEqual([['/Notes', { spaceId: 'r1', shared: false }]])
  })
  test('a shared space is marked shared', async () => {
    world.remote = [{ id: 'r9', name: 'Team', role: 'write' }]
    const { pairing, pairs } = engine()
    await pairSpaces('t', pairing)
    expect(pairs.get('/Team')).toEqual({ spaceId: 'r9', shared: true })
  })
  test('asked twice at once, pairs once', async () => {
    world.local = [{ id: 'n', name: 'Notes', root: '/Notes' }]
    const { pairing } = engine()
    await Promise.all([pairSpaces('t', pairing), pairSpaces('t', pairing)])
    expect(world.made).toEqual(['Notes'])
    expect(world.remembered).toBe(1)
  })
})
describe('a folder that is not the one its space was in', () => {
  test('takes a name of its own and goes up as its own space, while the space keeps its name and gets a folder', async () => {
    world.local = [
      { id: 'n', name: 'Notes', root: '/Notes' },
      { id: 'o', name: 'Notes 2', root: '/Notes 2' },
    ]
    world.remote = [
      { id: 'r1', name: 'Notes', role: 'owner' },
      { id: 'r2', name: 'Notes 2', role: 'owner' },
    ]
    world.homes.set('/Notes', 'r1')
    const { pairing, pairs } = engine()
    pairing.pair('/Notes', 'r1', false)
    pairing.pair('/Notes 2', 'r2', false)
    expect(await placedApart('/Notes', 'r1')).toBe('/Notes')
    expect(world.local.map((one) => [one.id, one.root])).toEqual([
      ['n', '/Notes 3'],
      ['o', '/Notes 2'],
      ['Notes', '/Notes'],
    ])
    await pairSpaces('t', pairing)
    expect(world.made).toEqual(['Notes 3'])
    expect(Object.fromEntries([...pairs].map(([root, one]) => [root, one.spaceId]))).toEqual({
      '/Notes': 'r1',
      '/Notes 2': 'r2',
      '/Notes 3': 'r-Notes 3',
    })
  })
  test('is left as it is while it cannot be renamed', async () => {
    world.local = [{ id: 'n', name: 'Notes', root: '/Notes' }]
    world.remote = [{ id: 'r1', name: 'Notes', role: 'owner' }]
    world.stuck = true
    await expect(placedApart('/Notes', 'r1')).rejects.toThrow('in use')
    expect(world.local).toEqual([{ id: 'n', name: 'Notes', root: '/Notes' }])
  })
  test('stays when the space it is not of is deleted before it went up', async () => {
    world.local = [{ id: 'n', name: 'Notes', root: '/Notes' }]
    world.remote = [{ id: 'r1', name: 'Notes', role: 'owner' }]
    world.homes.set('/Notes', 'r1')
    const { pairing } = engine()
    pairing.pair('/Notes', 'r1', false)
    await placedApart('/Notes', 'r1')
    world.remote = []
    world.deleted = ['r1']
    await pairSpaces('t', pairing)
    expect(world.binned).toEqual(['Notes'])
    expect(world.made).toEqual(['Notes 2'])
  })
})
describe('two engines pairing at once', () => {
  test('pair one after the other, so a space of the account comes down once', async () => {
    world.remote = [{ id: 'r1', name: 'Work', role: 'owner' }]
    const one = engine()
    const other = engine()
    await Promise.all([pairSpaces('t', one.pairing), pairSpaces('t', other.pairing)])
    expect(world.local.map((space) => space.root)).toEqual(['/Work'])
    expect(other.pairs.get('/Work')).toEqual({ spaceId: 'r1', shared: false })
  })
})
describe('a space the account deleted while this device was open', () => {
  const plans = () => [{ id: 'p', name: 'Plans', root: '/Plans' }]
  test('leaves this device for its Recently deleted and is never made again', async () => {
    world.local = plans()
    world.deleted = ['r1']
    const { pairing, pairs } = engine()
    pairing.pair('/Plans', 'r1', false)
    await pairSpaces('t', pairing)
    expect(world.binned).toEqual(['p'])
    expect([...pairs]).toEqual([])
    expect(world.made).toEqual([])
  })
  test('keeps its pairing while it cannot be removed here, and is removed on a later pass, never made again', async () => {
    world.local = plans()
    world.deleted = ['r1']
    world.homes.set('/Plans', 'r1')
    world.stuck = true
    const { pairing, pairs } = engine()
    pairing.pair('/Plans', 'r1', false)
    await pairSpaces('t', pairing)
    await pairSpaces('t', pairing)
    expect([...pairs]).toEqual([['/Plans', { spaceId: 'r1', shared: false }]])
    expect(world.homes.get('/Plans')).toBe('r1')
    expect(world.made).toEqual([])
    world.stuck = false
    await pairSpaces('t', pairing)
    expect(world.binned).toEqual(['p'])
    expect([...pairs]).toEqual([])
    expect(world.made).toEqual([])
  })
  test('is removed, not made again, when only the folder it lived in is remembered', async () => {
    world.local = plans()
    world.deleted = ['r1']
    world.homes.set('/Plans', 'r1')
    world.stuck = true
    const { pairing, pairs } = engine()
    await pairSpaces('t', pairing)
    expect(world.made).toEqual([])
    expect([...pairs]).toEqual([])
    world.stuck = false
    await pairSpaces('t', pairing)
    expect(world.binned).toEqual(['p'])
    expect(world.homes.has('/Plans')).toBe(false)
    expect(world.made).toEqual([])
  })
  test('shared with this account, leaves when the owner deletes it or this account leaves it elsewhere, and is never made again', async () => {
    world.local = plans()
    world.stuck = true
    const { pairing, pairs } = engine()
    pairing.pair('/Plans', 'r1', true)
    await pairSpaces('t', pairing)
    expect([...pairs]).toEqual([['/Plans', { spaceId: 'r1', shared: true }]])
    expect(world.made).toEqual([])
    world.stuck = false
    await pairSpaces('t', pairing)
    expect(world.binned).toEqual(['p'])
    expect([...pairs]).toEqual([])
    expect(world.made).toEqual([])
  })
})
describe('a space renamed on the account while this device was open', () => {
  test('stays paired by its id under its old folder, and no new space is made', async () => {
    world.local = [{ id: 'p', name: 'Plans', root: '/Plans' }]
    world.remote = [{ id: 'r1', name: 'Ideas', role: 'owner' }]
    const { pairing, pairs } = engine()
    pairing.pair('/Plans', 'r1', false)
    await pairSpaces('t', pairing)
    expect(world.made).toEqual([])
    expect(world.local.map((one) => one.root)).toEqual(['/Plans'])
    expect([...pairs]).toEqual([['/Plans', { spaceId: 'r1', shared: false }]])
  })
})
describe('the Essentials of a paired space (#2556)', () => {
  test('come to a guest as they come to an account', async () => {
    world.holder = 'guest:g1'
    world.remote = [{ id: 'r1', name: 'Work', role: 'write' }]
    await pairSpaces('t', engine().pairing)
    expect(world.adopted).toEqual([['/Work', 'guest:g1']])
  })
  test('are kept by a member who may only read as their own', async () => {
    world.remote = [{ id: 'r1', name: 'Work', role: 'read' }]
    await pairSpaces('t', engine().pairing)
    expect(world.adopted).toEqual([['/Work', 'u1']])
  })
})
