import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  spaces: [] as { id: string; name: string; root: string }[],
  aside: [] as { id: string; root: string; removed: string }[],
  made: [] as string[],
  asked: [] as string[],
  takesIds: false,
  icons: [] as string[],
  removed: [] as string[],
  ended: [] as string[],
  order: [] as string[],
  onMade: null as (() => Promise<void>) | null,
  online: true,
  expired: false,
  blocked: false,
  adopted: [] as { name: string; fresh: boolean }[],
  restored: true,
  onDisk: [] as { id: string; name: string; root: string }[],
  reading: null as Promise<void> | null,
  seed: null as string | null,
  shut: false,
  locks: () => Promise.resolve(),
}))
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  const { ApiError } = original
  return {
    api: {
      signOut: () => Promise.resolve({ ok: true as const }),
      createSpace: async (_token: string, name: string, id: string) => {
        world.made.push(name)
        world.asked.push(id)
        await world.onMade?.()
        if (!world.takesIds) return { space: { id: `made-${name}`, name } }
        return { space: { id, name: world.made[world.asked.indexOf(id)] } }
      },
      renameSpace: (_token: string, id: string, name: string) => {
        world.ended.push(`name ${id} ${name}`)
        return Promise.resolve({ space: { id, name } })
      },
      setSpaceIcon: (_token: string, id: string, icon: string | null) => {
        if (!world.online) return Promise.reject(new TypeError('Failed to fetch'))
        if (world.expired) return Promise.reject(new ApiError(401, 'sign in again'))
        world.ended.push(`icon ${id} ${icon}`)
        return Promise.resolve({ space: { id } })
      },
      deleteSpace: (_token: string, id: string) => {
        if (!world.online) return Promise.reject(new TypeError('Failed to fetch'))
        if (world.expired) return Promise.reject(new ApiError(401, 'sign in again'))
        if (world.blocked) return Promise.reject(new ApiError(403, 'request failed', '<html>'))
        world.ended.push(`delete ${id}`)
        return Promise.resolve({ ok: true })
      },
      leaveSpace: (_token: string, id: string) => {
        if (!world.online) return Promise.reject(new TypeError('Failed to fetch'))
        if (world.expired) return Promise.reject(new ApiError(401, 'sign in again'))
        world.ended.push(`leave ${id}`)
        return Promise.resolve({ ok: true })
      },
      reorderSpaces: (_token: string, order: string[]) => {
        if (!world.online) return Promise.reject(new TypeError('Failed to fetch'))
        if (world.expired) return Promise.reject(new ApiError(401, 'sign in again'))
        world.ended.push(`order ${order.join(' ')}`)
        return Promise.resolve({ ok: true })
      },
    },
  }
})
vi.mock('../../platform/src/tauri', () => ({
  invoke: () => Promise.reject(new Error('no disk here')),
  isNative: true,
  isDesktop: true,
  platform: () => 'windows',
}))
vi.mock('../../seeded/src/api', () => ({
  seedSpaceRoot: () => world.seed,
  forgetSeedSpace: () => (world.seed = null),
}))
vi.mock('./seed-space', () => ({
  untouchedSeedSpace: () => Promise.resolve(world.seed),
  seedsGone: () => Promise.resolve(),
}))
vi.mock('../../protect/src/api', () => ({ pulled: () => world.locks() }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get spaces() {
      return world.spaces
    },
    get heldSpaces() {
      return [...world.spaces, ...world.aside]
    },
    changeSpaces: (make: (all: typeof world.aside) => typeof world.aside) => {
      world.aside = make(world.aside)
    },
    get restored() {
      return world.restored
    },
    spacesKnown: async () => {
      if (world.restored) return
      await world.reading
      for (const one of world.onDisk) {
        if (!world.spaces.some((space) => space.root === one.root)) world.spaces.push(one)
      }
    },
    deleteSpace: (id: string) => {
      world.removed.push(id)
      return Promise.resolve()
    },
    renameSpace: async (id: string, name: string) => {
      if (world.shut) throw new Error('in use')
      const { leftMoved } = await import('../../left-spaces/src/api')
      const from = world.spaces.find((one) => one.id === id)?.root ?? ''
      world.spaces = world.spaces.map((one) => (one.id === id ? { id, name, root: `/${name}` } : one))
      leftMoved(from, `/${name}`)
    },
    adoptSpace: async (name: string, fresh: boolean, home?: string) => {
      world.adopted.push({ name, fresh })
      const existing = fresh ? undefined : world.spaces.find((one) => one.name === name)
      if (existing) return existing.root
      const { homeOf } = await import('../../left-spaces/src/api')
      const { account: signed } = await import('../../accounts/src/account.svelte')
      const kept = world.onDisk.find(
        (one) => one.name === name && home !== undefined && homeOf(one.root, signed.user?.id ?? null) === home,
      )
      if (kept) {
        world.spaces.push(kept)
        return kept.root
      }
      const root = `/${name} 2`
      world.spaces.push({ id: root, name: `${name} 2`, root })
      return root
    },
    device: {
      applyIcon: (root: string) => {
        world.icons.push(root)
        return null
      },
    },
    bookmarks: { adopt: () => Promise.resolve() },
    applySpaceOrder: (roots: string[]) => {
      world.order = roots
    },
  },
}))
const { account } = await import('../../accounts/src/account.svelte')
const { pairSpaces } = await import('./space-pairing')
const { forgetAccount, keepApart, leaveSpaces, leftBy, meetsByName } = await import('../../left-spaces/src/api')
const { holder, owed, send } = await import('../../space-owed/src/api')
const ended = (who: string) => Object.keys(owed(who, 'end'))
function pairing() {
  const pairs: { root: string; spaceId: string; shared: boolean }[] = []
  return {
    pairs,
    pairing: {
      pairs: () => pairs,
      pair: (root: string, spaceId: string, shared: boolean) => void pairs.push({ root, spaceId, shared }),
      unpair: () => undefined,
      share: () => undefined,
    },
  }
}
function signedIn(id: string, spaces: string[]) {
  account.user = { id, email: `${id}@example.com` } as typeof account.user
  account.token = `token-${id}`
  account.spaces = spaces.map((name) => ({ id: `${id}-${name}`, name, role: 'owner' })) as never
  account.deletedSpaces = []
}
beforeEach(async () => {
  await account.signOut()
  localStorage.clear()
  for (const one of ['a', 'b', 'u1']) forgetAccount(one)
  world.spaces = [
    { id: '1', name: 'Hunt out', root: '/Hunt out' },
    { id: '2', name: 'Fresh', root: '/Fresh' },
  ]
  world.made = []
  world.asked = []
  world.takesIds = false
  world.adopted = []
  world.icons = []
  world.removed = []
  world.ended = []
  world.order = []
  world.online = true
  world.expired = false
  world.blocked = false
  world.onMade = null
  world.restored = true
  world.onDisk = []
  world.reading = null
  world.seed = null
  world.shut = false
  world.locks = () => Promise.resolve()
})
test('the locks of the account are here before pairing is done, and pairing outlives their failure', async () => {
  signedIn('b', ['Fresh'])
  let land = (): void => undefined
  world.locks = vi.fn(() => new Promise<void>((done) => (land = done)))
  let done = false
  const going = pairSpaces('token-b', pairing().pairing).then(() => (done = true))
  await vi.waitFor(() => expect(world.locks).toHaveBeenCalledOnce())
  await vi.dynamicImportSettled()
  expect(done).toBe(false)
  land()
  await going
  world.locks = () => Promise.reject(new Error('no answer'))
  await pairSpaces('token-b', pairing().pairing)
})
test('each space made in the account is said to the archive before its folder is known as that space, and one refused holds back no other (lxorb/orden-issues#2991)', async () => {
  const { homeOf } = await import('../../left-spaces/src/api')
  const said: unknown[] = []
  const gone = providePort('spaces.archived', {
    listed: () => Promise.resolve(),
    made: ({ id, root }) => Promise.resolve(void said.push([id, homeOf(root, 'b')])),
  })
  signedIn('b', [])
  const { pairing: held } = pairing()
  world.onMade = () => (world.made.length === 2 ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve())
  await expect(pairSpaces('token-b', held)).rejects.toThrow('Failed to fetch')
  expect([said, homeOf('/Hunt out', 'b')]).toEqual([[['made-Hunt out', null]], 'made-Hunt out'])
  account.spaces = [{ id: 'made-Hunt out', name: 'Hunt out', role: 'owner' }] as never
  await pairSpaces('token-b', held)
  gone()
  expect(said).toEqual([
    ['made-Hunt out', null],
    ['made-Fresh', null],
  ])
})
describe('signing in on a device another account signed out of', () => {
  test('neither uploads nor pairs by name the spaces that account left here', async () => {
    leaveSpaces('a', ['/Hunt out'])
    signedIn('b', ['Hunt out'])
    const { pairs, pairing: held } = pairing()
    await pairSpaces('token-b', held)
    expect(world.made).toEqual(['Fresh'])
    expect(pairs.some((one) => one.root === '/Hunt out')).toBe(false)
    expect(world.adopted).toEqual([{ name: 'Hunt out', fresh: true }])
    expect(pairs).toContainEqual({ root: '/Hunt out 2', spaceId: 'b-Hunt out', shared: false })
    expect(leftBy('/Hunt out')).toBe('a')
    expect(leftBy('/Fresh')).toBe('b')
  })
  test('gives them back to the account that left them', async () => {
    leaveSpaces('a', ['/Hunt out'])
    signedIn('a', ['Hunt out'])
    const { pairs, pairing: held } = pairing()
    await pairSpaces('token-a', held)
    expect(pairs).toContainEqual({ root: '/Hunt out', spaceId: 'a-Hunt out', shared: false })
    expect(world.made).toEqual(['Fresh'])
    expect(leftBy('/Hunt out')).toBe('a')
  })
})
test('a space kept separate goes up as its own under a name nobody has, and never meets one by its name (lxorb/orden-issues#3085)', async () => {
  world.spaces = [{ id: '1', name: 'Plans', root: '/Plans' }]
  signedIn('a', ['Plans', 'Plans 2'])
  keepApart('a', ['/Plans', '/Ideas'])
  const { pairs, pairing: held } = pairing()
  world.shut = true
  await pairSpaces('token-a', held)
  expect(pairs.filter((one) => one.root === '/Plans')).toEqual([])
  expect([world.made, meetsByName('/Plans', 'a')]).toEqual([[], false])
  world.shut = false
  world.spaces.push({ id: '2', name: 'Ideas', root: '/Ideas' })
  await pairSpaces('token-a', held)
  expect(pairs).toContainEqual({ root: '/Ideas', spaceId: 'made-Ideas', shared: false })
  expect(pairs).toContainEqual({ root: '/Plans 3', spaceId: 'made-Plans 3', shared: false })
  expect([world.made, meetsByName('/Plans 3', 'a')]).toEqual([['Plans 3', 'Ideas'], true])
})
describe('a space whose making was not answered', () => {
  beforeEach(() => {
    world.takesIds = true
    world.spaces = [{ id: '1', name: 'Plans', root: '/Plans' }]
    world.onMade = () => Promise.reject(new TypeError('Failed to fetch'))
  })
  const listed = (id: string, name: string) =>
    (account.spaces = [...account.spaces, { id, name, role: 'owner' }] as typeof account.spaces)
  test('is asked for again by its id and is the space of its folder, kept separate or not (lxorb/orden-issues#3224)', async () => {
    for (const [taken, name] of [
      [['Plans'], 'Plans 2'],
      [[], 'Plans'],
    ] as const) {
      world.spaces = [{ id: '1', name: 'Plans', root: '/Plans' }]
      world.made = []
      world.asked = []
      world.adopted = []
      localStorage.clear()
      signedIn('a', [...taken])
      if (taken.length) keepApart('a', ['/Plans'])
      const { pairs, pairing: held } = pairing()
      const answer = world.onMade
      await expect(pairSpaces('token-a', held)).rejects.toThrow('Failed to fetch')
      listed(world.asked[0] ?? '', name)
      world.onMade = null
      await pairSpaces('token-a', held)
      world.onMade = answer
      expect(world.made).toEqual([name, name])
      expect(new Set(world.asked).size).toBe(1)
      expect(pairs).toContainEqual({ root: `/${name}`, spaceId: world.asked[0], shared: false })
      expect(world.adopted.map((one) => one.name)).toEqual(taken)
    }
  })
  test('is one space also when its folder was renamed before the answer, and takes the new name (lxorb/orden-issues#3224)', async () => {
    signedIn('a', ['Plans'])
    keepApart('a', ['/Plans'])
    const { pairs, pairing: held } = pairing()
    await expect(pairSpaces('token-a', held)).rejects.toThrow('Failed to fetch')
    const id = world.asked[0] ?? ''
    listed(id, 'Plans 2')
    listed('a-other', 'Plans 2')
    world.onMade = null
    await pairSpaces('token-a', held)
    expect(world.asked).toEqual([id, id])
    expect(world.made).toEqual(['Plans 2', 'Plans 2 2'])
    expect(world.ended).toEqual([`name ${id} Plans 2 2`])
    expect(pairs.filter((one) => one.spaceId === id)).toEqual([{ root: '/Plans 2 2', spaceId: id, shared: false }])
  })
  test('is asked for by another id once the account refuses the first (lxorb/orden-issues#3224)', async () => {
    const { ApiError } = await import('../../accounts/src/api')
    signedIn('a', [])
    keepApart('a', ['/Plans'])
    const { pairs, pairing: held } = pairing()
    world.onMade = () => Promise.reject(new ApiError(400, 'no space can be made with that id'))
    await expect(pairSpaces('token-a', held)).rejects.toThrow('no space')
    expect(meetsByName('/Plans', 'a')).toBe(false)
    world.onMade = null
    await pairSpaces('token-a', held)
    expect(new Set(world.asked).size).toBe(2)
    expect(pairs).toEqual([{ root: '/Plans', spaceId: world.asked[1], shared: false }])
  })
})
test('a folder whose name holds a character that turns text is the space of its cleaned name, not a second one', async () => {
  world.spaces = [{ id: '1', name: 'C++\u200E plans', root: '/C++\u200E plans' }]
  signedIn('a', ['C++ plans'])
  const { pairs, pairing: held } = pairing()
  await pairSpaces('token-a', held)
  expect(pairs).toEqual([{ root: '/C++\u200E plans', spaceId: 'a-C++ plans', shared: false }])
  expect([world.made, world.adopted, world.ended]).toEqual([[], [], []])
})
test('the default space of a new device takes the name and the notes of the account’s own, and is never deleted', async () => {
  world.spaces = [{ id: '1', name: 'Notes', root: '/Notes' }]
  world.seed = '/Notes'
  signedIn('a', ['Work'])
  const { pairs, pairing: held } = pairing()
  await pairSpaces('token-a', held)
  expect(world.spaces).toEqual([{ id: '1', name: 'Work', root: '/Work' }])
  expect(pairs).toEqual([{ root: '/Work', spaceId: 'a-Work', shared: false }])
  expect([world.removed, world.made, world.adopted]).toEqual([[], [], []])
  expect(world.seed).toBeNull()
  expect([leftBy('/Work'), leftBy('/Notes')]).toEqual(['a', null])
})
test('a space made on the account is listed right away, so its settings meet the account without waiting for the next round', async () => {
  signedIn('a', [])
  const listed = vi.spyOn(account, 'loadSpaces').mockResolvedValue()
  const { pairing: held } = pairing()
  await pairSpaces('token-a', held)
  expect(world.made).toEqual(['Hunt out', 'Fresh'])
  expect(listed).toHaveBeenCalledTimes(1)
  account.spaces = held.pairs().map((one) => ({ id: one.spaceId, name: one.root.slice(1), role: 'owner' })) as never
  await pairSpaces('token-a', held)
  expect(listed).toHaveBeenCalledTimes(1)
  listed.mockRestore()
})
describe('a space somebody shared that this device keeps', () => {
  function sharedWith(id: string, names: string[]) {
    signedIn(id, [])
    account.spaces = names.map((name) => ({ id: `${id}-${name}`, name, role: 'write' })) as never
  }
  async function keptOnce() {
    world.spaces = [{ id: '1', name: 'Team', root: '/Team' }]
    sharedWith('a', ['Team'])
    const first = pairing()
    first.pairs.push({ root: '/Team', spaceId: 'a-Team', shared: true })
    await pairSpaces('token-a', first.pairing)
    world.made = []
    world.adopted = []
  }
  test('is taken back into its folder on a new sign-in, not sent up as the account’s own and copied', async () => {
    await keptOnce()
    const { pairs, pairing: held } = pairing()
    await pairSpaces('token-a', held)
    expect(world.made).toEqual([])
    expect(world.adopted).toEqual([])
    expect(pairs).toEqual([{ root: '/Team', spaceId: 'a-Team', shared: true }])
    expect(world.spaces.map((one) => one.root)).toEqual(['/Team'])
  })
  test('comes back into its own folder after its link was dropped, not into a numbered copy', async () => {
    await keptOnce()
    world.spaces = []
    world.onDisk = [{ id: '1', name: 'Team', root: '/Team' }]
    const { pairs, pairing: held } = pairing()
    await pairSpaces('token-a', held)
    await pairSpaces('token-a', held)
    expect(world.made).toEqual([])
    expect(pairs).toEqual([{ root: '/Team', spaceId: 'a-Team', shared: true }])
    expect(world.spaces.map((one) => one.root)).toEqual(['/Team'])
  })
  test('is still copied beside a folder of that name it never lived in', async () => {
    world.spaces = []
    world.onDisk = [{ id: '1', name: 'Team', root: '/Team' }]
    sharedWith('a', ['Team'])
    const { pairs, pairing: held } = pairing()
    await pairSpaces('token-a', held)
    expect(pairs).toEqual([{ root: '/Team 2', spaceId: 'a-Team', shared: true }])
  })
  test('is not taken into the folder it lived in for another account', async () => {
    await keptOnce()
    world.spaces = []
    world.onDisk = [{ id: '1', name: 'Team', root: '/Team' }]
    signedIn('b', [])
    account.spaces = [{ id: 'a-Team', name: 'Team', role: 'write' }] as never
    const { pairs, pairing: held } = pairing()
    await pairSpaces('token-b', held)
    expect(pairs).toEqual([{ root: '/Team 2', spaceId: 'a-Team', shared: true }])
  })
})
describe('a space a guest has to sign in for (lxorb/orden-issues#1973)', () => {
  async function removedWith(locked: string[], unsent: boolean | null): Promise<string[]> {
    world.spaces = [{ id: 'kept', name: 'Team', root: '/Team' }]
    account.user = null
    account.token = 'guest-session'
    account.heardGuest({ id: 'g1', name: 'Windows wren' })
    account.spaces = []
    account.deletedSpaces = []
    account.lockedSpaces = locked
    const { pairs, pairing: held } = pairing()
    pairs.push({ root: '/Team', spaceId: 'team', shared: true })
    await pairSpaces('guest-session', unsent === null ? held : { ...held, unsent: () => Promise.resolve(unsent) })
    return world.removed
  }
  test('stays on the device while it holds something unsent', async () => {
    expect(await removedWith(['team'], true)).toEqual([])
  })
  test('goes once everything in it was sent', async () => {
    expect(await removedWith(['team'], false)).toEqual(['kept'])
  })
  test('is not any space they were taken out of', async () => {
    expect(await removedWith([], true)).toEqual(['kept'])
    world.removed = []
    expect(await removedWith(['another'], true)).toEqual(['kept'])
    world.removed = []
    expect(await removedWith(['team'], null)).toEqual(['kept'])
  })
})
describe('a paired space whose folder is not there (lxorb/orden-issues#2223)', () => {
  async function awayWith(unsent: boolean, theAccount?: 'deleted it' | 'is without it') {
    signedIn('u1', theAccount === undefined ? ['Work'] : [])
    if (theAccount === 'deleted it') account.deletedSpaces = ['u1-Work']
    world.spaces = []
    const unpaired: string[] = []
    const { pairs, pairing: held } = pairing()
    pairs.push({ root: '/Work', spaceId: 'u1-Work', shared: false })
    await pairSpaces('token-u1', {
      ...held,
      unpair: (root: string) => {
        unpaired.push(root)
        pairs.splice(
          pairs.findIndex((one) => one.root === root),
          1,
        )
      },
      unsent: () => Promise.resolve(unsent),
    })
    return {
      unpaired,
      pairs: pairs.map((one) => `${one.spaceId} ${one.root}`),
      adopted: world.adopted.map((one) => one.name),
    }
  }
  test('is kept, and not brought down again, while it holds something unsent', async () => {
    expect(await awayWith(true)).toEqual({ unpaired: [], pairs: ['u1-Work /Work'], adopted: [] })
  })
  test('deleted on the account is let go of, even holding something unsent', async () => {
    expect((await awayWith(true, 'deleted it')).unpaired).toEqual(['/Work'])
  })
  test('no longer a space of the account is let go of, even holding something unsent', async () => {
    expect((await awayWith(true, 'is without it')).unpaired).toEqual(['/Work'])
  })
  test('with nothing unsent is let go of and brought down again, as before', async () => {
    expect(await awayWith(false)).toEqual({ unpaired: ['/Work'], pairs: ['u1-Work /Work 2'], adopted: ['Work'] })
  })
})
describe('a space removed from this device (lxorb/orden-issues#2218)', () => {
  test('goes from it once nothing is unsent, and no space of its name is taken for it', async () => {
    signedIn('u1', ['Work'])
    world.spaces = [{ id: '1', name: 'Work', root: '/Work' }]
    const { pairs, pairing: held } = pairing()
    let unsent = true
    const round = () =>
      pairSpaces('token-u1', { ...held, unpair: () => void pairs.splice(0, 1), unsent: () => Promise.resolve(unsent) })
    await round()
    world.spaces = []
    world.aside = [{ id: '1', root: '/Work', removed: 'u1-Work' }]
    await round()
    expect(pairs.map((one) => one.root)).toEqual(['/Work'])
    unsent = false
    await round()
    expect([pairs, world.adopted]).toEqual([[], []])
    world.spaces = [{ id: '2', name: 'Work', root: '/Work 2' }]
    await round()
    expect(pairs.map((one) => one.spaceId)).not.toContain('u1-Work')
    expect([world.adopted, world.aside.length]).toEqual([[], 1])
    account.deletedSpaces = ['u1-Work']
    await round()
    expect(world.aside).toEqual([])
  })
})
describe('a round of pairing that starts before the window has read its spaces', () => {
  test('reads them first, so a space this device keeps is not made again as a copy', async () => {
    world.restored = false
    world.spaces = []
    world.onDisk = [{ id: '1', name: 'Team', root: '/Team' }]
    signedIn('a', ['Team'])
    const { pairs, pairing: held } = pairing()
    pairs.push({ root: '/Team', spaceId: 'a-Team', shared: false })
    await pairSpaces('token-a', held)
    expect(world.adopted).toEqual([])
    expect(world.spaces.map((one) => one.root)).toEqual(['/Team'])
    expect(pairs).toEqual([{ root: '/Team', spaceId: 'a-Team', shared: false }])
  })
  test('waits for the window to read them, so a space made there meanwhile is paired, not copied', async () => {
    world.restored = false
    world.spaces = []
    let read: () => void = () => undefined
    world.reading = new Promise<void>((done) => {
      read = done
    })
    signedIn('a', ['Notes'])
    const { pairs, pairing: held } = pairing()
    const round = pairSpaces('token-a', held)
    await new Promise((done) => setTimeout(done, 0))
    world.onDisk = [{ id: '1', name: 'Notes', root: '/Notes' }]
    read()
    await round
    expect(world.adopted).toEqual([])
    expect(world.spaces.map((one) => one.root)).toEqual(['/Notes'])
    expect(pairs).toEqual([{ root: '/Notes', spaceId: 'a-Notes', shared: false }])
  })
})
describe('a space sync keeps under another spelling of its folder', () => {
  test('wears its icon under the folder this device shows', async () => {
    world.spaces = [{ id: '1', name: 'Work', root: 'C:\\Users\\Ada\\Work' }]
    signedIn('a', ['Work'])
    const { pairs, pairing: held } = pairing()
    pairs.push({ root: 'c:/users/ada/work/', spaceId: 'a-Work', shared: false })
    await pairSpaces('token-a', held)
    expect(world.icons).toEqual(['C:\\Users\\Ada\\Work'])
    expect(world.made).toEqual([])
    expect(pairs).toHaveLength(1)
  })
})
describe('a space deleted while the account could not be reached', () => {
  test('is not brought back down, and the account is told once it answers', async () => {
    world.spaces = [{ id: '2', name: 'Fresh', root: '/Fresh' }]
    signedIn('a', ['Fresh', 'Gone'])
    world.online = false
    await send('token-a', 'a', 'end', 'a-Gone', 'delete')
    expect(ended('a')).toEqual(['a-Gone'])
    const { pairs, pairing: held } = pairing()
    pairs.push({ root: '/Fresh', spaceId: 'a-Fresh', shared: false })
    await pairSpaces('token-a', held)
    expect(world.adopted).toEqual([])
    expect(ended('a')).toEqual(['a-Gone'])
    world.online = true
    await pairSpaces('token-a', held)
    expect(world.adopted).toEqual([])
    expect(world.ended).toEqual(['delete a-Gone'])
    expect(ended('a')).toEqual([])
  })
  test('and one left is left once the account answers, for that account only', async () => {
    world.spaces = []
    signedIn('a', ['Theirs'])
    world.online = false
    await send('token-a', 'a', 'end', 'a-Theirs', 'leave')
    expect(ended('b')).toEqual([])
    world.online = true
    const { pairing: held } = pairing()
    await pairSpaces('token-a', held)
    expect(world.ended).toEqual(['leave a-Theirs'])
    expect(world.adopted).toEqual([])
  })
})
describe('a space deleted while something in the way answered for the account', () => {
  test('is still owed, and the account is told once it answers', async () => {
    world.spaces = []
    signedIn('a', ['Gone'])
    world.blocked = true
    await send('token-a', 'a', 'end', 'a-Gone', 'delete')
    expect(ended('a')).toEqual(['a-Gone'])
    world.blocked = false
    const { pairing: held } = pairing()
    await pairSpaces('token-a', held)
    expect(world.ended).toEqual(['delete a-Gone'])
    expect(ended('a')).toEqual([])
  })
})
describe('a space ended while the sign-in had run out', () => {
  test('is still owed, and is not brought back down once the account is in again', async () => {
    world.spaces = [{ id: '2', name: 'Fresh', root: '/Fresh' }]
    signedIn('a', ['Fresh', 'Gone'])
    world.expired = true
    await send('token-a', 'a', 'end', 'a-Gone', 'delete')
    await send('token-a', 'a', 'end', 'a-Fresh', 'leave')
    expect(ended('a')).toEqual(['a-Gone', 'a-Fresh'])
    world.expired = false
    const { pairing: held } = pairing()
    await pairSpaces('token-a', held)
    expect(world.ended).toEqual(['delete a-Gone', 'leave a-Fresh'])
    expect(world.adopted).toEqual([])
    expect(ended('a')).toEqual([])
  })
  test('keeps its icon and the order chosen for when the account is in again', async () => {
    world.spaces = [{ id: '1', name: 'Work', root: '/Work' }]
    signedIn('a', ['Work'])
    world.expired = true
    await send('token-a', 'a', 'icon', 'a-Work', { icon: 'star', tint: null })
    await send('token-a', 'a', 'order', 'order', ['a-Work'])
    expect(owed('a', 'icon')['a-Work']).toEqual({ icon: 'star', tint: null })
    world.expired = false
    const { pairs, pairing: held } = pairing()
    pairs.push({ root: '/Work', spaceId: 'a-Work', shared: false })
    await pairSpaces('token-a', held)
    expect(world.ended).toEqual(expect.arrayContaining(['icon a-Work star', 'order a-Work']))
    expect(owed('a', 'icon')['a-Work']).toBeUndefined()
  })
})
describe('the order the account keeps', () => {
  test('is put on the spaces it pairs, whatever each is called on this device', async () => {
    world.spaces = [
      { id: '1', name: 'Job', root: '/Job' },
      { id: '2', name: 'Home', root: '/Home' },
    ]
    signedIn('a', ['Home', 'Work'])
    const { pairs, pairing: held } = pairing()
    pairs.push({ root: '/Job', spaceId: 'a-Work', shared: false })
    pairs.push({ root: '/Home', spaceId: 'a-Home', shared: false })
    await pairSpaces('token-a', held)
    expect(world.order).toEqual(['/Home', '/Job'])
  })
})
describe('an icon chosen while the account could not be reached', () => {
  test('stays, and reaches the account once it answers', async () => {
    world.spaces = [{ id: '1', name: 'Work', root: '/Work' }]
    signedIn('a', ['Work'])
    world.online = false
    await send('token-a', 'a', 'icon', 'a-Work', { icon: 'star', tint: null })
    const { pairs, pairing: held } = pairing()
    pairs.push({ root: '/Work', spaceId: 'a-Work', shared: false })
    await pairSpaces('token-a', held)
    expect(world.icons).toEqual([])
    expect(owed('a', 'icon')['a-Work']).toEqual({ icon: 'star', tint: null })
    world.online = true
    await pairSpaces('token-a', held)
    expect(world.icons).toEqual([])
    expect(world.ended).toEqual(['icon a-Work star'])
    expect(owed('a', 'icon')['a-Work']).toBeUndefined()
    await pairSpaces('token-a', held)
    expect(world.icons).toEqual(['/Work'])
  })
})
test('a space deleted while the device pairs is not brought back by that same pairing', async () => {
  world.spaces = [{ id: '2', name: 'Fresh', root: '/Fresh' }]
  signedIn('a', ['Gone'])
  world.online = false
  world.onMade = () => send('token-a', 'a', 'end', 'a-Gone', 'delete')
  const { pairing: held } = pairing()
  await pairSpaces('token-a', held)
  expect(world.made).toEqual(['Fresh'])
  expect(world.adopted).toEqual([])
})
test('an order chosen while the account could not be reached is not undone by it', async () => {
  world.spaces = [
    { id: '1', name: 'Work', root: '/Work' },
    { id: '2', name: 'Home', root: '/Home' },
  ]
  signedIn('a', ['Work', 'Home'])
  const { pairs, pairing: held } = pairing()
  pairs.push({ root: '/Work', spaceId: 'a-Work', shared: false })
  pairs.push({ root: '/Home', spaceId: 'a-Home', shared: false })
  world.online = false
  await send('token-a', 'a', 'order', 'order', ['a-Home', 'a-Work'])
  await pairSpaces('token-a', held)
  expect(world.order).toEqual([])
  world.online = true
  await pairSpaces('token-a', held)
  expect(world.ended).toEqual(['order a-Home a-Work'])
  expect(world.order).toEqual([])
  await pairSpaces('token-a', held)
  expect(world.order).toEqual(['/Work', '/Home'])
})
test('a guest who left a space while away leaves it once the account answers', async () => {
  world.spaces = []
  account.user = null
  account.token = 'token-g'
  account.heardGuest({ id: 'g1', name: 'Ada' })
  account.spaces = [{ id: 'theirs', name: 'Theirs', role: 'write' }] as never
  const who = holder()
  expect(who).toBe('guest:g1')
  world.online = false
  await send('token-g', who ?? '', 'end', 'theirs', 'leave')
  world.online = true
  const { pairing: held } = pairing()
  await pairSpaces('token-g', held)
  expect(world.ended).toEqual(['leave theirs'])
  expect(world.adopted).toEqual([])
})
