import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { comesBack, goesAway } from '../../../../test/away'
import { elapse } from '../../../../test/effects/settle'
import type { SignIn } from '../../accounts/src/api'

interface World {
  about: {
    kind: 'invite' | 'link'
    space: string
    role: 'write' | 'read' | null
    email: string | null
    asks: boolean
    from: string | null
    signIn?: boolean
    note?: string | null
  } | null
  through: Record<string, unknown>
  refuse: string | null
  busy: number | null
  blocked: number | null
  unreachable: boolean
  invitationDown: boolean | Error
  asked: { key: string; options: Record<string, unknown> }[]
  askedAt: number[]
  shown: string | null
  passes: number
  path: string
  shared: Record<string, unknown>[]
  trees: Record<string, unknown>
  opened: { id: string; holding: boolean }[]
  holding: () => boolean
  withdrawn: { key: string; token: string | undefined }[]
  gate: Promise<void> | null
  accounts: boolean
  joinedBy: unknown[]
  treeGate: Promise<void> | null
  withdrawFails: 'network' | number | null
  met: 'known' | 'expired' | 'silent'
  unread: boolean
}
const { fresh, world } = vi.hoisted(() => {
  const fresh = (): World => ({
    about: null,
    through: {},
    refuse: null,
    busy: null,
    blocked: null,
    unreachable: false,
    invitationDown: false,
    asked: [],
    askedAt: [],
    shown: null,
    passes: 0,
    path: `/join/${'a'.repeat(64)}`,
    shared: [],
    trees: {},
    opened: [],
    holding: () => false,
    withdrawn: [],
    gate: null,
    accounts: false,
    joinedBy: [],
    treeGate: null,
    withdrawFails: null,
    met: 'known',
    unread: false,
  })
  return { fresh, world: fresh() }
})
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  const said = original.through((token) => Promise.resolve(token))
  return {
    api: {
      invitation: () =>
        world.blocked
          ? Promise.reject(new original.ApiError(world.blocked, 'request failed', '<html>'))
          : world.invitationDown
            ? Promise.reject(
                world.invitationDown === true ? new Error('the network is not there') : world.invitationDown,
              )
            : world.about
              ? Promise.resolve(world.about)
              : Promise.reject(
                  new original.ApiError(404, 'that link has expired', {
                    error: 'that link has expired',
                  }),
                ),
      join: async (key: string, options: Record<string, unknown> & { token?: SignIn } = {}) => {
        world.askedAt.push(Date.now())
        world.asked.push({ key, options: options.token ? { ...options, token: await said(options.token) } : options })
        world.joinedBy.push(world.asked.at(-1)?.options.token)
        if (world.gate) await world.gate
        if (world.unreachable) return Promise.reject(new Error('the network is not there'))
        if (world.blocked) {
          return Promise.reject(new original.ApiError(world.blocked, 'request failed', '<html>'))
        }
        if (world.refuse) {
          return Promise.reject(new original.ApiError(404, world.refuse, { error: world.refuse }))
        }
        if (world.busy) {
          const error = 'that link is busy, try again in a minute'
          return Promise.reject(new original.ApiError(world.busy, error, { error }))
        }
        return Promise.resolve(world.through)
      },
      withdraw: async (key: string, token: SignIn) => {
        world.withdrawn.push({ key, token: await said(token) })
        if (world.withdrawFails === 'network') return Promise.reject(new Error('offline'))
        if (world.withdrawFails) {
          const error = 'that link has expired'
          return Promise.reject(new original.ApiError(world.withdrawFails, error, { error }))
        }
        return Promise.resolve()
      },
      verifyCode: (email: string) => Promise.resolve({ token: 'session', user: { id: 'u1', email, name: null } }),
      me: (token: string) =>
        world.met === 'known' && world.accounts
          ? Promise.resolve({ user: { id: `user-${token}`, email: `${token}@example.com`, name: token, nicks: [] } })
          : world.met === 'known'
            ? Promise.resolve({ guest: { id: 'g1', name: 'Windows wren' } })
            : Promise.reject(
                world.met === 'silent'
                  ? new TypeError('no answer')
                  : new original.ApiError(401, 'sign in first', { error: 'sign in first' }),
              ),
      listSpaces: () => Promise.resolve({ spaces: [], deleted: [] }),
      shared: () => Promise.resolve({ shared: world.shared }),
      sharedTree: async (_token: string, id: string) => {
        if (world.treeGate) await world.treeGate
        return world.trees[id] ?? Promise.reject(new Error('no tree'))
      },
      readNote: async (by: SignIn) => {
        if (world.unread) throw new TypeError('no answer')
        if (world.accounts && !world.joinedBy.includes(await said(by)))
          throw new original.ApiError(404, 'no such note', { error: 'no such note' })
        return { content: '{}' }
      },
    },
  }
})
const shown = vi.hoisted(() => ({
  spaces: [{ id: 'here', name: 'Plans', root: '/Plans' }],
  showSpace: (id: string) => {
    world.shown = id
    return Promise.resolve()
  },
  showingShared: (id: string) => world.opened.some((one) => one.id === id),
  openShared: (item: { id: string }) => {
    world.opened.push({ id: item.id, holding: world.holding() })
  },
}))
vi.mock('../../workspace/src/api', () => ({ workspace: shown }))
vi.mock('../../collab/src/api', () => ({ deviceName: () => 'Windows' }))
vi.mock('../../platform/src/api', async (original) =>
  (await import('../../../../test/away')).awayFrom(await original<typeof import('../../platform/src/api')>()),
)
class Page extends EventTarget {
  location = {
    get pathname() {
      return world.path
    },
  }
  history = {
    replaceState: (_state: unknown, _title: string, url: string) => {
      world.path = url
    },
  }
}
let joining: typeof import('./joining.svelte').joining
let account: typeof import('../../accounts/src/account.svelte').account
await import('./joining.svelte')
const TOKEN = 'a'.repeat(64)
const space = { id: 'space-1', name: 'Plans', role: 'write' }
beforeEach(async () => {
  localStorage.clear()
  const page = new Page()
  vi.stubGlobal('window', page)
  vi.stubGlobal('location', page.location)
  Object.assign(world, fresh())
  vi.resetModules()
  const contracts = await import('@orden/contracts')
  contracts.providePort('workspace.view', { ...contracts.workspaceView(), ...shown })
  const { serveSyncStore } = await import('../../../../test/sync-store')
  serveSyncStore({
    pass: () => {
      world.passes += 1
      return Promise.resolve()
    },
    remoteIdFor: (root) => (root === '/Plans' ? 'space-1' : null),
  })
  await import('../../sharing-ports')
  ;({ joining } = await import('./joining.svelte'))
  ;({ account } = await import('../../accounts/src/account.svelte'))
  world.holding = () => !!joining.invitation
})
afterEach(() => joining.dismiss())
const invite = {
  kind: 'invite' as const,
  space: 'Plans',
  role: 'write' as const,
  email: 'ada@example.com',
  asks: false,
  from: 'Emil',
}
const open = {
  kind: 'link' as const,
  space: 'Plans',
  role: 'write' as const,
  email: null,
  asks: false,
  from: 'Emil',
}
const approval = { ...open, asks: true }
const letIn = { guest: { id: 'g1', name: 'Ada' }, space }
const waiting = { token: 'guest-session', guest: { id: 'g1', name: 'Ada' }, waiting: true }
async function asksAsAda() {
  await joining.start()
  joining.told = 'Ada'
  await joining.tell()
}
describe('a mailed invitation', () => {
  beforeEach(() => {
    world.about = invite
    world.through = { code: true, email: 'ada@example.com', resendIn: 30 }
  })
  test('signs nobody in, and asks for the code mailed to the invited address', async () => {
    await joining.start()
    expect(world.path).toBe(`/join/${TOKEN}`)
    expect(joining.step).toBeNull()
    expect(account.signedIn).toBe(false)
    expect(account.form.open).toBe(true)
    expect(account.form.step).toBe('code')
    expect(account.form.email).toBe('ada@example.com')
    expect(world.shown).toBeNull()
  })
  test('opens the space in one pass once the code is typed, as the account, after the notes here are settled', async () => {
    await joining.start()
    world.through = { space }
    expect(await account.form.verify('123456')).toBe(true)
    const { settleLocalNotes } = await import('../../sync-left/src/settling')
    await settleLocalNotes()
    expect(account.syncable).toBe(true)
    await joining.walkThrough()
    expect(account.user?.email).toBe('ada@example.com')
    expect(world.asked.map((one) => one.options.token)).toEqual([undefined, 'session'])
    expect(world.passes).toBe(1)
    expect(world.path).toBe('/')
    expect(joining.link).toBeNull()
  })
})
describe('a link anybody may follow', () => {
  beforeEach(() => {
    world.about = open
    world.through = { token: 'guest-session', guest: { id: 'g1', name: 'Windows wren' }, space }
  })
  test('lands in the space as a guest, with nothing shown and nothing asked', async () => {
    await joining.start()
    expect(joining.step).toBeNull()
    expect(account.guest?.name).toBe('Windows wren')
    expect(account.user).toBeNull()
    expect(account.signedIn).toBe(true)
    expect(world.shown).toBe('here')
    expect(world.asked[0]?.options.device).toBe('Windows')
    expect(account.settling.on).toBe(false)
    expect(account.syncable).toBe(true)
  })
})
describe('a link to a whole space, followed with no account (lxorb/orden-issues#1973)', () => {
  const locked = { ...open, role: null, from: null, signIn: true }
  beforeEach(() => {
    world.about = locked
    world.through = { space }
  })
  test('asks for the address first, and walks no link', async () => {
    await joining.start()
    expect(account.form.open).toBe(true)
    expect(account.form.step).toBe('email')
    expect(world.asked).toEqual([])
    expect(joining.step).toBeNull()
    expect(joining.covering).toBe(false)
    expect(world.path).toBe(`/join/${TOKEN}`)
  })
  test('opens the space once signed in, walking the link as the account', async () => {
    await joining.start()
    account.form.email = 'ada@example.com'
    await account.form.verify('123456')
    await joining.walkThrough()
    expect(world.asked).toEqual([{ key: TOKEN, options: expect.objectContaining({ token: 'session' }) as unknown }])
    expect(world.shown).toBe('here')
    expect(joining.step).toBeNull()
  })
  test('stops a guest still waiting to be let in, and asks them to sign in', async () => {
    localStorage.setItem('orden:session', 'guest-session')
    localStorage.setItem('orden:waiting', TOKEN)
    world.path = '/'
    await account.restore()
    await joining.start()
    expect(account.form.open).toBe(true)
    expect(joining.step).toBeNull()
    expect(world.asked).toEqual([])
    expect(localStorage.getItem('orden:waiting')).toBeNull()
  })
  test('names who is waited on once the account has asked', async () => {
    world.through = { waiting: true, from: 'Emil' }
    await joining.start()
    account.form.email = 'ada@example.com'
    await account.form.verify('123456')
    await joining.walkThrough()
    expect(joining.step).toBe('waiting')
    expect(joining.invitation?.from).toBe('Emil')
  })
})
describe('a link that asks first', () => {
  beforeEach(() => {
    world.about = approval
    world.through = waiting
  })
  test('asks one field, and nothing is sent while it is empty', async () => {
    await joining.start()
    expect(joining.step).toBe('asking')
    joining.told = '  '
    await joining.tell()
    expect(world.asked).toEqual([])
  })
  test.each([
    [' Ada ', { name: 'Ada' }],
    ['ada@example.com', { email: 'ada@example.com' }],
  ])('sends %j as the name or the address it is', async (told, sent) => {
    await joining.start()
    joining.told = told
    await joining.tell()
    const { name, email } = world.asked[0]?.options ?? {}
    expect({ name, email }).toEqual(sent)
  })
  test('waits on the owner with the session it was given and the link kept, asking as asking again, until the owner accepts', async () => {
    await asksAsAda()
    expect(joining.step).toBe('waiting')
    expect(account.guest?.name).toBe('Ada')
    expect(world.shown).toBeNull()
    expect(localStorage.getItem('orden:waiting')).toBe(TOKEN)
    expect(world.asked[0]?.options.again).toBeUndefined()
    world.through = letIn
    await joining.walkThrough()
    expect(world.asked.at(-1)?.options.again).toBe(true)
    expect(joining.step).toBeNull()
    expect(world.shown).toBe('here')
    expect(localStorage.getItem('orden:waiting')).toBeNull()
  })
  test('keeps waiting when something in the way answers instead of the account', async () => {
    await asksAsAda()
    world.blocked = 403
    await joining.walkThrough()
    expect(joining.step).toBe('waiting')
    expect(localStorage.getItem('orden:waiting')).toBe(TOKEN)
  })
  test('picks the wait back up on the next launch', async () => {
    localStorage.setItem('orden:session', 'guest-session')
    localStorage.setItem('orden:waiting', TOKEN)
    world.path = '/'
    await account.restore()
    expect(account.guest?.name).toBe('Windows wren')
    await joining.start()
    expect(joining.step).toBe('waiting')
    expect(world.asked[0]?.key).toBe(TOKEN)
    expect(world.asked[0]?.options.again).toBe(true)
    expect(joining.shown).toBe(false)
  })
  test('goes on asking after a launch whose first ask did not arrive', async () => {
    vi.useFakeTimers()
    try {
      localStorage.setItem('orden:session', 'guest-session')
      localStorage.setItem('orden:waiting', TOKEN)
      world.path = '/'
      world.unreachable = true
      await account.restore()
      await joining.start()
      expect(joining.step).toBe('waiting')
      world.unreachable = false
      const asks = world.asked.length
      await vi.advanceTimersByTimeAsync(4000)
      expect(world.asked.length).toBe(asks + 1)
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('waiting on the owner', () => {
  beforeEach(async () => {
    world.about = approval
    world.through = waiting
    await asksAsAda()
  })
  test('keeps waiting when a request never arrives, and is let in by the next', async () => {
    world.unreachable = true
    await joining.walkThrough()
    expect(joining.step).toBe('waiting')
    expect(localStorage.getItem('orden:waiting')).toBe(TOKEN)
    expect(joining.error).toBe('the network is not there')
    world.unreachable = false
    world.through = letIn
    await joining.walkThrough()
    expect(joining.step).toBeNull()
    expect(world.shown).toBe('here')
  })
  test('ends when the service says the link is finished', async () => {
    world.refuse = 'that link has expired'
    await joining.walkThrough()
    expect(joining.step).toBe('gone')
    expect(localStorage.getItem('orden:waiting')).toBeNull()
  })
  test('can be closed, and goes on asking out of sight', async () => {
    expect(joining.shown).toBe(true)
    joining.close()
    expect(joining.shown).toBe(false)
    expect(joining.step).toBe('waiting')
    expect(localStorage.getItem('orden:waiting')).toBe(TOKEN)
    world.through = letIn
    await joining.walkThrough()
    expect(joining.step).toBeNull()
    expect(world.shown).toBe('here')
  })
  test('says so when the owner declines a wait that was closed', async () => {
    joining.close()
    world.through = { guest: { id: 'g1', name: 'Ada' }, declined: true }
    await joining.walkThrough()
    expect(joining.step).toBe('declined')
    expect(joining.shown).toBe(true)
  })
  test('does not begin for a link that was closed while its answer was being taken in (lxorb/orden-issues#3057)', async () => {
    joining.dismiss()
    world.path = `/join/${TOKEN}`
    await joining.start()
    const arrive = vi.spyOn(account, 'arrive').mockImplementation(() => {
      joining.dismiss()
      return Promise.resolve(true)
    })
    await joining.walkThrough()
    expect(arrive).toHaveBeenCalledOnce()
    expect(joining.step).toBeNull()
    expect(localStorage.getItem('orden:waiting')).toBeNull()
  })
  test('can be cancelled, which takes the request back from the owner', async () => {
    await joining.cancel()
    expect(joining.step).toBeNull()
    expect(joining.shown).toBe(false)
    expect(localStorage.getItem('orden:waiting')).toBeNull()
    expect(world.withdrawn).toEqual([{ key: TOKEN, token: 'guest-session' }])
  })
  test('is still waiting when the request could not be taken back', async () => {
    world.withdrawFails = 'network'
    await joining.cancel()
    expect(joining.step).toBe('waiting')
    expect(joining.shown).toBe(true)
    expect(localStorage.getItem('orden:waiting')).toBe(TOKEN)
    expect(joining.error).toBe('offline')
  })
  test('is over when the link that made the request has gone', async () => {
    world.withdrawFails = 404
    await joining.cancel()
    expect(joining.step).toBeNull()
    expect(localStorage.getItem('orden:waiting')).toBeNull()
  })
  test('stays cancelled when an ask was already on its way', async () => {
    let letGo: () => void = () => undefined
    world.gate = new Promise<void>((done) => (letGo = done))
    const asking = joining.walkThrough()
    void joining.cancel()
    world.through = letIn
    letGo()
    await asking
    expect(joining.step).toBeNull()
    expect(joining.shown).toBe(false)
    expect(world.shown).toBeNull()
  })
  test('ends with the session it was asked under', async () => {
    await account.signOut()
    expect(joining.step).toBeNull()
    expect(localStorage.getItem('orden:waiting')).toBeNull()
  })
  test('asks once at a time, however often it is asked', async () => {
    const asks = world.asked.length
    await Promise.all([joining.walkThrough(), joining.walkThrough()])
    expect(world.asked.length).toBe(asks + 1)
  })
})
describe('the asking behind a wait', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    world.about = approval
    world.through = waiting
    await asksAsAda()
  })
  afterEach(() => {
    vi.useRealTimers()
    Reflect.deleteProperty(globalThis, 'document')
  })
  test('asks at once when the tab is back on screen', async () => {
    const page = Object.assign(new EventTarget(), { visibilityState: 'hidden' })
    Object.defineProperty(globalThis, 'document', { value: page, configurable: true })
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    const asks = world.asked.length
    page.visibilityState = 'visible'
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(world.asked.length).toBe(asks + 1)
  })
  test('on a phone with the app in the background asks no more, and asks once as soon as the app is back', async () => {
    const asks = world.asked.length
    goesAway()
    await elapse(60 * 60_000)
    expect(world.asked.length).toBe(asks)
    comesBack()
    await elapse(0)
    expect(world.asked.length).toBe(asks + 1)
  })
  test('is quick for two minutes, then slower step by step, and a few dozen asks in an hour', async () => {
    await vi.advanceTimersByTimeAsync(3_600_000)
    const at = world.askedAt
    const gaps = at.slice(1).map((one, before) => (one - (at[before] ?? 0)) / 1000)
    expect([...new Set(gaps)]).toEqual([3, 20, 40, 80, 120])
    expect(gaps.lastIndexOf(3)).toBe(39)
    expect(gaps.length).toBeLessThan(90)
  })
})
describe('a link that asks first, put aside before anything is typed', () => {
  beforeEach(() => {
    world.about = approval
    world.through = waiting
  })
  test('keeps the name and the link for when it is opened again', async () => {
    await joining.start()
    joining.told = 'Ada'
    joining.close()
    expect(joining.shown).toBe(false)
    expect(joining.aside).toBe(true)
    joining.reopen()
    expect(joining.told).toBe('Ada')
    await joining.tell()
    expect(world.asked[0]?.key).toBe(TOKEN)
    expect(joining.step).toBe('waiting')
  })
})
describe('a link followed while the network is down', () => {
  beforeEach(() => {
    world.about = open
    world.through = { token: 'guest-session', guest: { id: 'g1', name: 'Ada' }, space }
  })
  test('says so and may be tried again when the invitation does not arrive', async () => {
    world.invitationDown = true
    await joining.start()
    expect(joining.step).toBe('failed')
    expect(joining.error).toBe('the network is not there')
    expect(world.path).toBe(`/join/${TOKEN}`)
    world.invitationDown = false
    await joining.retry()
    expect(joining.step).toBeNull()
    expect(joining.error).toBeNull()
    expect(world.shown).toBe('here')
  })
  test.each<[string, Partial<World>, string | null]>([
    ['the join does not arrive', { unreachable: true }, 'the network is not there'],
    ['the link answers 429 for a moment', { busy: 429 }, 'that link is busy, try again in a minute'],
    ['the link answers 408 for a moment', { busy: 408 }, 'that link is busy, try again in a minute'],
    ['something in the way answers 403', { blocked: 403 }, null],
    ['something in the way answers 404', { blocked: 404 }, null],
  ])('may be tried again when %s', async (_why, fault, says) => {
    Object.assign(world, fault)
    await joining.start()
    expect(joining.step).toBe('failed')
    if (says) expect(joining.error).toBe(says)
    Object.assign(world, { unreachable: false, busy: null, blocked: null })
    await joining.retry()
    expect(joining.step).toBeNull()
    expect(world.shown).toBe('here')
  })
  test.each<[string, Partial<World>, string]>([
    ['the ask does not arrive', { unreachable: true }, 'the network is not there'],
    ['the link is busy for a moment', { busy: 429 }, 'that link is busy, try again in a minute'],
  ])('keeps the name asked for when %s', async (_why, fault, says) => {
    world.about = approval
    await joining.start()
    joining.told = 'Ada'
    Object.assign(world, fault)
    await joining.tell()
    expect(joining.step).toBe('asking')
    expect(joining.told).toBe('Ada')
    expect(joining.error).toBe(says)
  })
})
describe('a link that opens nothing', () => {
  test('says one line, the code is what is left, and it goes once it has been read', async () => {
    world.about = null
    await joining.start()
    expect(joining.step).toBe('gone')
    expect(account.signedIn).toBe(false)
    joining.dismiss()
    expect(joining.step).toBeNull()
  })
  test('says why, when the walk through is what refused', async () => {
    world.about = invite
    world.refuse = 'that invitation was sent to another address'
    await joining.start()
    expect(joining.step).toBe('gone')
    expect(joining.error).toBe('that invitation was sent to another address')
  })
})
test.each(['/', '/join/not-hexadecimal'])('the address %s holds no link, and nothing is asked', async (path) => {
  world.path = path
  await joining.start()
  expect(joining.step).toBeNull()
  expect(world.asked).toEqual([])
})
const board = {
  id: 'note-1',
  path: '/board.canvas',
  name: 'board',
  role: 'write',
  updatedAt: 1,
  owner: { name: 'Emil' },
  space: { id: 'space-1', name: 'Plans' },
}
describe('a link to one file, followed with no account', () => {
  beforeEach(() => {
    world.about = { ...open, note: 'board' }
    world.through = {
      token: 'guest-session',
      guest: { id: 'g1', name: 'Windows wren' },
      item: board,
    }
    world.shared = [board]
  })
  test('is followed as the account that was signed in while the link was asked about (lxorb/orden-issues#2768)', async () => {
    const go: (() => void)[] = []
    const gate = () => new Promise<void>((done) => go.push(done))
    world.gate = gate()
    const started = joining.start()
    await vi.waitFor(() => expect(world.asked).toHaveLength(1))
    await account.arrive(account.question(), 'session', { user: { id: 'u1', email: 'ada@example.com', name: null } })
    world.gate = gate()
    world.through = { token: 'g-token', guest: { id: 'g1', name: 'Ada' }, item: board }
    go[0]?.()
    await vi.waitFor(() => expect(world.asked).toHaveLength(2))
    world.through = { item: board }
    go[1]?.()
    await started
    expect(world.asked[1]?.options).toMatchObject({ token: 'session', guest: 'g-token' })
    expect(account.user?.id).toBe('u1')
  })
  test('opens the file, and holds the link until it has', async () => {
    await joining.start()
    expect(world.opened).toEqual([{ id: 'note-1', holding: true }])
    expect(joining.invitation).toBeNull()
    expect(joining.step).toBeNull()
  })
})
describe('a guest a link gave one file to, coming back', () => {
  beforeEach(() => {
    world.path = '/'
    localStorage.setItem('orden:session', 'guest-session')
  })
  test('is back in the file, which no tab is kept of between launches', async () => {
    world.shared = [board]
    await account.restore()
    await joining.start()
    expect(world.opened.map((one) => one.id)).toEqual(['note-1'])
  })
  test('chooses from the list when there is more than one', async () => {
    world.shared = [board, { ...board, id: 'note-2', name: 'plan' }]
    await account.restore()
    await joining.start()
    expect(world.opened).toEqual([])
  })
})
const folder = { ...board, id: 'trip', path: 'Trip/Trip.md', name: 'Trip' }
const tree = {
  root: { id: 'trip', path: 'Trip/Trip.md' },
  notes: [
    { id: 'trip', path: 'Trip/Trip.md', title: 'Trip', kind: 'note', updatedAt: 1 },
    { id: 'day-1', path: 'Trip/Day one.md', title: 'Day one', kind: 'note', updatedAt: 1 },
    { id: 'day-2', path: 'Trip/Day two.md', title: 'Day two', kind: 'note', updatedAt: 1 },
  ],
}
describe('a link to a folder note, in the address bar (lxorb/orden-issues#1892)', () => {
  beforeEach(() => {
    world.about = { ...open, note: 'Trip' }
    world.through = { token: 'guest-session', guest: { id: 'g1', name: 'Windows wren' }, item: folder }
    world.shared = [folder]
    world.trees = { trip: tree }
  })
  test('stays there once the note is open, and holds the link it came by', async () => {
    await joining.start()
    expect(world.opened.map((one) => one.id)).toEqual(['trip'])
    expect(world.path).toBe(`/join/${TOKEN}`)
    expect(joining.link).toEqual({ token: TOKEN, root: 'trip' })
  })
  test('opens the note inside it names when loaded again, and not the folder note first', async () => {
    world.path = `/join/${TOKEN}/day-1`
    await joining.start()
    expect(world.opened.map((one) => one.id)).toEqual(['day-1'])
    expect(world.path).toBe(`/join/${TOKEN}/day-1`)
    expect(joining.link).toEqual({ token: TOKEN, root: 'trip' })
  })
  test('opens the folder note when the note it names is not inside', async () => {
    world.path = `/join/${TOKEN}/sibling`
    await joining.start()
    expect(world.opened.map((one) => one.id)).toEqual(['trip'])
  })
  test('comes back by the same link after the invitation in it was used up', async () => {
    localStorage.setItem('orden:session', 'guest-session')
    await account.restore()
    await joining.start()
    world.about = null
    world.path = `/join/${TOKEN}/day-2`
    world.opened = []
    await joining.start()
    expect(joining.step).toBeNull()
    expect(world.opened.map((one) => one.id)).toEqual(['day-2'])
    expect(joining.link).toEqual({ token: TOKEN, root: 'trip' })
  })
  test('is still a used up link to somebody who never opened it here', async () => {
    world.about = null
    await joining.start()
    expect(joining.step).toBe('gone')
    expect(world.opened).toEqual([])
  })
  test('holds the cover until the tree beside the note is here, so its sidebar is drawn open at once (lxorb/orden-issues#1966)', async () => {
    let free: () => void = () => undefined
    world.treeGate = new Promise<void>((go) => (free = go))
    const started = joining.start()
    await vi.waitFor(() => expect(world.opened.map((one) => one.id)).toEqual(['trip']))
    const { sharedWithYou } = await import('./sharing.svelte')
    expect(joining.covering).toBe(true)
    expect(joining.link).toBeNull()
    expect(sharedWithYou.trees.trip).toBeUndefined()
    free()
    await started
    expect(sharedWithYou.trees.trip).toEqual(tree)
    expect(joining.link).toEqual({ token: TOKEN, root: 'trip' })
    expect(joining.covering).toBe(false)
  })
  test('does not hold the note back for a tree that never comes (lxorb/orden-issues#1966)', async () => {
    world.treeGate = new Promise<void>(() => undefined)
    await joining.start()
    expect(world.opened.map((one) => one.id)).toEqual(['trip'])
    expect(joining.step).toBeNull()
    expect(joining.covering).toBe(false)
    expect(joining.link).toEqual({ token: TOKEN, root: 'trip' })
  })
  test('puts away a tree still on its way when the session goes (lxorb/orden-issues#1966)', async () => {
    let free: () => void = () => undefined
    world.treeGate = new Promise<void>((go) => (free = go))
    const started = joining.start()
    await vi.waitFor(() => expect(world.opened.map((one) => one.id)).toEqual(['trip']))
    const { sharedWithYou } = await import('./sharing.svelte')
    sharedWithYou.forget()
    world.shared = []
    free()
    await started
    expect(sharedWithYou.trees).toEqual({})
  })
  test('gives the address bar back once the session is gone', async () => {
    await joining.start()
    joining.dismiss()
    expect(world.path).toBe('/')
    expect(joining.link).toBeNull()
  })
})
describe('a link to a whole space that is slow to come (lxorb/orden-issues#1944)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    world.about = open
    world.through = { token: 'guest-session', guest: { id: 'g1', name: 'Windows wren' }, space }
  })
  afterEach(() => vi.useRealTimers())
  async function servedStore(remoteIdFor: (root: string) => string | null) {
    const { serveSyncStore } = await import('../../../../test/sync-store')
    serveSyncStore({ pass: () => new Promise<void>(() => undefined), remoteIdFor })
  }
  async function ran(work: Promise<unknown>, most: number): Promise<boolean> {
    const ended = { done: false }
    void work.then(() => (ended.done = true))
    for (let spent = 0; spent < most && !ended.done; spent += 500) {
      await vi.dynamicImportSettled()
      await vi.advanceTimersByTimeAsync(500)
    }
    await vi.dynamicImportSettled()
    return ended.done
  }
  test('shows the space without waiting for every note in it to arrive', async () => {
    await servedStore((root) => (root === '/Plans' ? 'space-1' : null))
    expect(await ran(joining.start(), 1_000)).toBe(true)
    expect(world.shown).toBe('here')
    expect(world.path).toBe('/')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(joining.step).toBeNull()
    expect(joining.covering).toBe(false)
  })
  test('says so when a whole pass has not brought the space, and opens it when tried again', async () => {
    let known = false
    const { serveSyncStore } = await import('../../../../test/sync-store')
    const remoteIdFor = (root: string) => (known && root === '/Plans' ? 'space-1' : null)
    serveSyncStore({ pass: () => Promise.resolve(true), remoteIdFor })
    expect(await ran(joining.start(), 25_000)).toBe(true)
    expect(joining.step).toBe('failed')
    expect(joining.error).toMatch(/too long/)
    expect(world.path).toBe(`/join/${TOKEN}`)
    known = true
    expect(await ran(joining.retry(), 5_000)).toBe(true)
    expect(world.shown).toBe('here')
    expect(joining.covering).toBe(false)
  })
  test('waits for the sync of an account that was signed in this moment (lxorb/orden-issues#3494)', async () => {
    let known = false
    const { serveSyncStore } = await import('../../../../test/sync-store')
    const remoteIdFor = (root: string) => (known && root === '/Plans' ? 'space-1' : null)
    serveSyncStore({ engineReady: false, pass: () => Promise.resolve(false), remoteIdFor })
    const started = joining.start()
    expect(await ran(started, 10_000)).toBe(false)
    known = true
    expect(await ran(started, 5_000)).toBe(true)
    expect(world.shown).toBe('here')
  })
  test('waits for a pass as long as it goes on (lxorb/orden-issues#3494)', async () => {
    let known = false
    await servedStore((root) => (known && root === '/Plans' ? 'space-1' : null))
    const started = joining.start()
    expect(await ran(started, 90_000)).toBe(false)
    expect(joining.step).toBeNull()
    known = true
    expect(await ran(started, 5_000)).toBe(true)
    expect(world.shown).toBe('here')
    expect(world.asked).toHaveLength(1)
  })
})
describe('a link opened for the first time (lxorb/orden-issues#3494)', () => {
  beforeEach(() => {
    world.about = { ...open, note: 'board' }
    world.through = { token: 'guest-session', guest: { id: 'g1', name: 'Windows wren' }, item: board }
    world.shared = [board]
  })
  const opens = () => vi.waitFor(() => expect(joining.link).toEqual({ token: TOKEN, root: 'note-1' }))
  test('opens as nobody when the session kept here is one the account no longer knows', async () => {
    localStorage.setItem('orden:session', 'expired-session')
    world.met = 'expired'
    await joining.start(account.restore())
    expect(world.opened.map((one) => one.id)).toEqual(['note-1'])
    expect(world.asked.map((one) => one.options.token)).toEqual([undefined])
    expect(world.path).toBe(`/join/${TOKEN}`)
  })
  test('ends and may be tried again when the account does not say whose session it is', async () => {
    localStorage.setItem('orden:session', 'guest-session')
    world.met = 'silent'
    void account.restore()
    await joining.start()
    expect(joining.step).toBe('failed')
    world.met = 'known'
    world.through = { item: board }
    await joining.retry()
    await opens()
  })
  test('ends and may be tried again when the note itself does not come', async () => {
    world.unread = true
    await joining.start()
    expect(joining.step).toBe('failed')
    expect(world.opened).toEqual([])
    world.unread = false
    world.through = { item: board }
    await joining.retry()
    await opens()
  })
  test.each(['does not come', 'is gone'])(
    'ends with a page that loads again when a part of the app %s',
    async (how) => {
      const { CodeLate } = await import('../../platform/src/api')
      const gone = new TypeError('Failed to fetch dynamically imported module: /assets/one-file-9f.js')
      const reload = vi.fn()
      Object.assign(location, { reload })
      world.invitationDown = how === 'is gone' ? gone : new CodeLate(Promise.resolve(false))
      await joining.start()
      expect(joining.step).toBe('failed')
      await joining.retry()
      expect(reload).toHaveBeenCalledOnce()
    },
  )
  test.each(['before', 'after'])('opens with the session another window put here %s it was open', async (when) => {
    let answer = (): void => undefined
    if (when === 'before') world.gate = new Promise<void>((done) => (answer = done))
    const restored = account.restore()
    const started = joining.start(restored)
    if (when === 'after') {
      await started
      await opens()
    } else await vi.waitFor(() => expect(world.asked).toHaveLength(1))
    world.gate = null
    world.opened = []
    world.through = { item: board }
    localStorage.setItem('orden:session', 'other-session')
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'orden:session' }))
    answer()
    await opens()
    expect(world.asked.at(-1)?.options.token).toBe('other-session')
    expect(world.path).toBe(`/join/${TOKEN}`)
  })
  describe('as an account', () => {
    const putHere = (session: string) => {
      localStorage.setItem('orden:session', session)
      window.dispatchEvent(Object.assign(new Event('storage'), { key: 'orden:session' }))
    }
    beforeEach(() => {
      world.accounts = true
      world.through = { item: board }
    })
    test('is joined by the account that is here when it opens', async () => {
      localStorage.setItem('orden:session', 'A')
      await account.restore()
      let answer = (): void => undefined
      world.gate = new Promise<void>((done) => (answer = done))
      void joining.start()
      await vi.waitFor(() => expect(world.asked).toHaveLength(1))
      putHere('B')
      world.gate = null
      answer()
      await opens()
      expect(world.joinedBy).toEqual(['A', 'B'])
      expect(joining.step).toBeNull()
    })
    test('is opened only by whoever pressed it', async () => {
      localStorage.setItem('orden:session', 'A')
      await account.restore()
      await joining.start()
      await opens()
      putHere('B')
      await vi.waitFor(() => expect(account.who).toBe('user-B'))
      expect(world.joinedBy).toEqual(['A'])
      expect(joining.link).toBeNull()
      expect(world.path).toBe('/')
    })
    test.each([
      ['the address', { signIn: true }],
      ['the name', { asks: true }],
    ])('goes on from asking for %s when another window signs in', async (_, needs) => {
      world.about = { ...open, note: 'board', ...needs }
      await account.restore()
      await joining.start()
      expect(world.joinedBy).toEqual([])
      putHere('B')
      await opens()
      expect(world.joinedBy).toEqual(['B'])
    })
    test('is waited on only by whoever pressed it', async () => {
      localStorage.setItem('orden:session', 'A')
      localStorage.setItem('orden:waiting', TOKEN)
      world.path = '/'
      world.met = 'expired'
      await joining.start(account.restore())
      expect(localStorage.getItem('orden:waiting')).toBeNull()
    })
    test('is asked for again only by whoever asked', async () => {
      world.about = { ...open, note: 'board', asks: true }
      world.through = { waiting: true }
      localStorage.setItem('orden:session', 'A')
      await account.restore()
      await joining.start()
      expect(joining.step).toBe('waiting')
      putHere('B')
      await vi.waitFor(() => expect(account.who).toBe('user-B'))
      expect(world.joinedBy).toEqual(['A'])
      expect(joining.step).toBeNull()
    })
    test('stays put aside when another window signs in', async () => {
      world.about = { ...open, note: 'board', asks: true }
      await account.restore()
      await joining.start()
      joining.close()
      putHere('B')
      await vi.waitFor(() => expect(account.who).toBe('user-B'))
      expect(joining.busy).toBe(false)
      expect(joining.aside).toBe(true)
    })
    test.each(['opening', 'failed'])('is put away by a sign-out while %s', async (at) => {
      localStorage.setItem('orden:session', 'A')
      await account.restore()
      let answer = (): void => undefined
      if (at === 'opening') world.gate = new Promise<void>((done) => (answer = done))
      else world.unreachable = true
      const started = joining.start()
      if (at === 'failed') await started
      else await vi.waitFor(() => expect(world.asked).toHaveLength(1))
      await account.signOut()
      answer()
      await started
      expect(joining.covering).toBe(false)
      expect(world.path).toBe('/')
      expect(world.joinedBy).toEqual(['A'])
      expect(world.opened).toEqual([])
    })
  })
  test('is put away when another window signed out', async () => {
    void account.restore()
    await joining.start()
    await opens()
    localStorage.removeItem('orden:session')
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'orden:session' }))
    expect(joining.link).toBeNull()
    expect(world.path).toBe('/')
    expect(world.asked).toHaveLength(1)
  })
})
