import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { RemoteSpace } from './routes'

const server = vi.hoisted(() => ({
  resendIn: 30,
  refuse: false,
  meFails: 0,
  meStatus: null as number | null,
  meBody: null as Record<string, string> | string | null,
  meCalls: 0,
  spacesFail: false,
  meIsAGuest: false,
  handedOver: null as string | null | undefined,
  codes: 0,
  asked: [] as string[],
  cancelled: false,
  spacesHeld: null as Promise<void> | null,
}))
vi.mock('./client', async (importOriginal) => {
  const original = await importOriginal<typeof import('./client')>()
  return {
    ...original,
    api: {
      requestCode: () => {
        server.codes += 1
        return Promise.resolve({ ok: true as const, resendIn: server.resendIn })
      },
      verifyCode: (_email: string, _code: string, guest?: string) => {
        server.handedOver = guest ?? null
        server.asked.push('verifyCode')
        if (server.refuse) {
          return Promise.reject(new original.ApiError(400, 'that code is not right'))
        }
        return Promise.resolve({
          token: 'session',
          user: { id: 'u1', email: 'me@example.com', name: null },
          ...(server.cancelled ? { deletionCancelled: true } : {}),
        })
      },
      me: () => {
        server.meCalls += 1
        if (server.meCalls <= server.meFails) {
          return Promise.reject(
            server.meStatus === null
              ? new Error('the network is not there yet')
              : new original.ApiError(server.meStatus, 'no', server.meBody ?? { error: 'sign in first' }),
          )
        }
        return Promise.resolve(
          server.meIsAGuest
            ? { guest: { id: 'g1', name: 'Windows wren' } }
            : { user: { id: 'u1', email: 'me@example.com', name: null } },
        )
      },
      listSpaces: async () => {
        if (server.spacesFail) throw new Error('the network is not there yet')
        if (!server.spacesHeld) return { spaces: [], deleted: [] }
        await server.spacesHeld
        return { spaces: [{ id: 's1', name: 'Theirs' }], deleted: [] }
      },
      signOut: () => Promise.resolve({ ok: true as const }),
      rename: (_token: string, name: string) => Promise.resolve({ user: { id: 'u1', email: 'me@example.com', name } }),
      usage: () => Promise.resolve({ used: 0, limit: 0 }),
    },
  }
})
vi.mock('../../ui-kit/src/message', () => ({
  message: (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback),
}))
vi.mock('../../sharing/src/api', () => ({
  sharedWithYou: { load: () => Promise.resolve() },
}))
function memoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
    clear: () => store.clear(),
  }
}
vi.stubGlobal('localStorage', memoryStorage())
let account: typeof import('./account.svelte').account
let connectors: typeof import('./connectors.svelte').connectors
let usage: typeof import('./usage.svelte').usage
await import('./account.svelte')
await import('./connectors.svelte')
await import('./usage.svelte')
const REEVALUATING = 120_000
beforeEach(async () => {
  localStorage.clear()
  server.refuse = false
  server.resendIn = 30
  server.meFails = 0
  server.meStatus = null
  server.meBody = null
  server.meCalls = 0
  server.spacesFail = false
  server.meIsAGuest = false
  server.handedOver = undefined
  server.codes = 0
  server.asked.length = 0
  server.cancelled = false
  server.spacesHeld = null
  vi.resetModules()
  ;({ account } = await import('./account.svelte'))
  ;({ connectors } = await import('./connectors.svelte'))
  connectors.restore()
  ;({ usage } = await import('./usage.svelte'))
  account.email = 'me@example.com'
}, REEVALUATING)
describe('the countdown to another code', () => {
  test('runs at one a second, however often a code is asked for', async () => {
    vi.useFakeTimers()
    try {
      await account.requestCode()
      expect(account.resendIn).toBe(30)
      await vi.advanceTimersByTimeAsync(5000)
      expect(account.resendIn).toBe(25)
      await account.requestCode()
      expect(account.resendIn).toBe(30)
      await vi.advanceTimersByTimeAsync(5000)
      expect(account.resendIn).toBe(25)
    } finally {
      vi.useRealTimers()
    }
  })
  test('sends one code however many times the form is submitted', async () => {
    await Promise.all([account.requestCode(), account.requestCode()])
    expect(server.codes).toBe(1)
    expect(account.step).toBe('code')
  })
  test('stops once there is nothing left to wait for', async () => {
    vi.useFakeTimers()
    try {
      server.resendIn = 2
      await account.requestCode()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(account.resendIn).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('a name given to the account', () => {
  test('keeps the picture and the rest of the profile the account already had', async () => {
    await account.verify('123456')
    const face = { s: 'a'.repeat(64), l: 'b'.repeat(64) }
    if (account.user) account.user = { ...account.user, avatar: face, bio: 'Writes things' }
    await account.rename('Ada')
    expect(account.user).toMatchObject({ name: 'Ada', avatar: face, bio: 'Writes things' })
  })
})
describe('a code that is refused', () => {
  test('leaves the sheet open with something to read', async () => {
    server.refuse = true
    expect(await account.verify('000000')).toBe(false)
    expect(account.signedIn).toBe(false)
    expect(account.error).toBe('that code is not right')
    expect(localStorage.getItem('orden:session')).toBeNull()
  })
})
describe('a code that is accepted', () => {
  test('signs in and holds syncing back until the notes here are settled', async () => {
    expect(await account.verify('123456')).toBe(true)
    expect(account.signedIn).toBe(true)
    expect(account.settling).toBe(true)
    expect(account.syncable).toBe(false)
    expect(localStorage.getItem('orden:session')).toBe('session')
    account.settled()
    expect(account.syncable).toBe(true)
  })
  test('says nothing about a deletion when none was pending', async () => {
    localStorage.setItem('orden:leaving', '{"email":"other@example.com","on":9999999999999}')
    expect(await account.verify('123456')).toBe(true)
    expect(account.staying).toBe(false)
    expect(localStorage.getItem('orden:leaving')).not.toBeNull()
  })
  test('that cancelled a pending deletion says so, forgets the day kept here, and stops saying it on sign-out', async () => {
    server.cancelled = true
    localStorage.setItem('orden:leaving', '{"email":"me@example.com","on":9999999999999}')
    expect(await account.verify('123456')).toBe(true)
    expect(account.staying).toBe(true)
    expect(localStorage.getItem('orden:leaving')).toBeNull()
    await account.signOut()
    expect(account.staying).toBe(false)
  })
  test('signing out forgets the session and everything about it', async () => {
    await account.verify('123456')
    account.settled()
    await account.signOut()
    expect(account.signedIn).toBe(false)
    expect(account.token).toBeNull()
    expect(account.spaces).toEqual([])
    expect(localStorage.getItem('orden:session')).toBeNull()
  })
  test('a listing of spaces that comes back after signing out is not kept', async () => {
    await account.verify('123456')
    account.settled()
    let release: () => void = () => undefined
    server.spacesHeld = new Promise((done) => (release = done))
    const loading = account.loadSpaces().catch(() => undefined)
    await account.signOut()
    release()
    await loading
    expect(account.spaces).toEqual([])
    expect(account.listed).toBe(false)
  })
  test('signing out takes what was read for that account with it', async () => {
    await account.verify('123456')
    account.settled()
    connectors.freshToken = 'mcp-secret'
    connectors.clients = [{ id: 'c1', name: 'Claude', readOnly: true, createdAt: 0, lastUsedAt: null }]
    connectors.token = { exists: true, readOnly: true, lastUsedAt: null }
    usage.used = 900
    usage.limit = 1000
    usage.dismissed = true
    usage.full = true
    await account.signOut()
    expect(connectors.freshToken).toBeNull()
    expect(connectors.clients).toEqual([])
    expect(connectors.token).toBeNull()
    expect(usage.limit).toBe(0)
    expect(usage.full).toBe(false)
    expect(usage.warning).toBe(false)
  })
})
describe('the status choice', () => {
  const space = (chats: boolean, people: string[]): RemoteSpace =>
    ({ id: 's', name: 'S', role: 'owner', shared: true, chats, people }) as never
  test('shows only with a space that has chats and somebody else in it (lxorb/orden-issues#1928)', () => {
    account.spaces = []
    expect(account.statusShown).toBe(false)
    account.spaces = [space(true, [])]
    expect(account.statusShown).toBe(false)
    account.spaces = [space(false, ['u2'])]
    expect(account.statusShown).toBe(false)
    account.spaces = [space(false, ['u2']), space(true, ['u3'])]
    expect(account.statusShown).toBe(true)
    account.spaces = []
  })
})
describe('the storage warning', () => {
  test('shows while sync hears the account has no room for a file, even dismissed before', () => {
    usage.used = 100
    usage.limit = 1000
    usage.dismissed = true
    expect(usage.warning).toBe(false)
    usage.syncFull(true)
    expect(usage.warning).toBe(true)
    usage.dismissed = true
    usage.syncFull(true)
    expect(usage.warning).toBe(false)
    usage.syncFull(false)
    usage.dismissed = false
    expect(usage.warning).toBe(false)
  })
})
describe('six digits', () => {
  test('are the emailed code, and they alone sign in', async () => {
    expect(account.step).toBe('email')
    expect(await account.verify('123456')).toBe(true)
    expect(server.asked).toEqual(['verifyCode'])
    expect(account.signedIn).toBe(true)
  })
  test('and a refused one stays on the code, to try again', async () => {
    account.askForCode('me@example.com', 0)
    server.refuse = true
    expect(await account.verify('000000')).toBe(false)
    expect(account.step).toBe('code')
    expect(account.signedIn).toBe(false)
  })
})
async function restore(): Promise<void> {
  vi.useFakeTimers()
  try {
    const restoring = account.restore()
    await vi.advanceTimersByTimeAsync(10_000)
    await restoring
  } finally {
    vi.useRealTimers()
  }
}
describe('restoring a session', () => {
  test('has looked for the session once its token is read, before the account answers', async () => {
    localStorage.setItem('orden:session', 'session')
    server.meFails = Infinity
    vi.useFakeTimers()
    try {
      const restoring = account.restore()
      await account.looked
      expect(account.token).toBe('session')
      expect(account.signedIn).toBe(false)
      await vi.advanceTimersByTimeAsync(10_000)
      await restoring
    } finally {
      vi.useRealTimers()
    }
  })
  test('keeps a token the account could not be asked about', async () => {
    localStorage.setItem('orden:session', 'session')
    server.meFails = Infinity
    await restore()
    expect(account.signedIn).toBe(false)
    expect(localStorage.getItem('orden:session')).toBe('session')
  })
  test('settles into signed in when the first try came too early', async () => {
    localStorage.setItem('orden:session', 'session')
    server.meFails = 2
    await restore()
    expect(account.signedIn).toBe(true)
    expect(server.meCalls).toBe(3)
    expect(localStorage.getItem('orden:session')).toBe('session')
  })
  test('signs in later in the same launch once the account can be reached again', async () => {
    localStorage.setItem('orden:session', 'session')
    server.meFails = 6
    vi.useFakeTimers()
    try {
      const restoring = account.restore()
      await vi.advanceTimersByTimeAsync(10_000)
      await restoring
      expect(account.signedIn).toBe(false)
      await vi.advanceTimersByTimeAsync(5 * 60_000)
      expect(account.signedIn).toBe(true)
      expect(account.user?.id).toBe('u1')
      const asked = server.meCalls
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(server.meCalls).toBe(asked)
    } finally {
      vi.useRealTimers()
    }
  })
  test('stops asking about a session that was signed out meanwhile', async () => {
    localStorage.setItem('orden:session', 'session')
    server.meFails = Infinity
    vi.useFakeTimers()
    try {
      const restoring = account.restore()
      await vi.advanceTimersByTimeAsync(10_000)
      await restoring
      await account.signOut()
      const asked = server.meCalls
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(server.meCalls).toBe(asked)
      expect(account.signedIn).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
  test('signs out only when the account refuses the token', async () => {
    localStorage.setItem('orden:session', 'session')
    server.meFails = Infinity
    server.meStatus = 401
    await restore()
    expect(account.signedIn).toBe(false)
    expect(localStorage.getItem('orden:session')).toBeNull()
    expect(server.meCalls).toBe(1)
  })
  test.each([
    [401, '<html>blocked</html>'],
    [403, '<html>Attention Required! | Cloudflare</html>'],
    [403, { error: 'that is not something a token can do' }],
  ])('keeps the session when something in the way answers %i', async (status, body) => {
    localStorage.setItem('orden:session', 'session')
    server.meFails = Infinity
    server.meStatus = status
    server.meBody = body
    await restore()
    expect(account.signedIn).toBe(false)
    expect(account.token).toBe('session')
    expect(localStorage.getItem('orden:session')).toBe('session')
  })
  test('asks the account before ending a session sync was refused for', async () => {
    localStorage.setItem('orden:session', 'session')
    await restore()
    expect(account.signedIn).toBe(true)
    const asked = server.meCalls
    expect(account.signedOutBy(new Error('offline'))).toBe(false)
    expect(account.signedOutBy(Object.assign(new Error('blocked'), { status: 401 }))).toBe(true)
    await vi.waitFor(() => expect(server.meCalls).toBe(asked + 1))
    expect(account.signedIn).toBe(true)
    server.meFails = Infinity
    server.meStatus = 401
    expect(account.signedOutBy(Object.assign(new Error('ended'), { status: 401 }))).toBe(true)
    await vi.waitFor(() => expect(account.token).toBeNull())
    expect(localStorage.getItem('orden:session')).toBeNull()
  })
  test('keeps the session when the spaces cannot be listed', async () => {
    localStorage.setItem('orden:session', 'session')
    server.spacesFail = true
    await restore()
    expect(account.signedIn).toBe(true)
    expect(localStorage.getItem('orden:session')).toBe('session')
  })
})
describe('a session whose account cannot be reached (lxorb/orden-issues#1722)', () => {
  const offlineAfterSigningIn = async () => {
    await account.verify('123456')
    account.settled()
    vi.resetModules()
    ;({ account } = await import('./account.svelte'))
    server.meFails = Infinity
    await restore()
  }
  test('is known by its name and is not signed out', async () => {
    await offlineAfterSigningIn()
    expect(account.user).toBeNull()
    expect(account.unreached).toBe(true)
    expect(account.known).toEqual({ id: 'u1', email: 'me@example.com', name: null })
    expect(account.name).toBe('me')
  })
  test('says Offline where it would ask to sign in', async () => {
    await offlineAfterSigningIn()
    const { busy } = await import('../../ui-kit/src/api')
    account.ask()
    expect(account.open).toBe(false)
    expect(busy.trouble).toBe('Offline')
  })
  test('is asked about at once when the network comes back', async () => {
    vi.stubGlobal('window', new EventTarget())
    try {
      await offlineAfterSigningIn()
      server.meFails = 0
      window.dispatchEvent(new Event('online'))
      await vi.waitFor(() => expect(account.signedIn).toBe(true))
      expect(account.unreached).toBe(false)
    } finally {
      vi.unstubAllGlobals()
      vi.stubGlobal('localStorage', memoryStorage())
    }
  })
  test('leaves no name behind once signed out or refused', async () => {
    await offlineAfterSigningIn()
    await account.signOut()
    expect(account.unreached).toBe(false)
    expect(account.name).toBeNull()
    expect(localStorage.getItem('orden:account-known')).toBeNull()
  })
  test('never wears the name of an account when it turns out to be a guest', async () => {
    await account.verify('123456')
    server.meIsAGuest = true
    await account.recheck()
    expect(localStorage.getItem('orden:account-known')).toBeNull()
    expect(account.name).toBe('Windows wren')
  })
})
describe('a session a share link handed out', () => {
  test('is a guest: signed in, with no account behind it', async () => {
    server.meIsAGuest = true
    localStorage.setItem('orden:session', 'guest-session')
    await account.restore()
    expect(account.signedIn).toBe(true)
    expect(account.guest?.name).toBe('Windows wren')
    expect(account.user).toBeNull()
    expect(account.accountToken).toBeNull()
    expect(account.name).toBe('Windows wren')
  })
  test('tells what was owed meanwhile that no account will hear it', async () => {
    let told = 0
    account.holdsNoAccount(() => told++)
    server.meIsAGuest = true
    localStorage.setItem('orden:session', 'guest-session')
    await account.restore()
    expect(told).toBe(1)
  })
  test('tells it too when no session is saved, and not when an account answers', async () => {
    let told = 0
    account.holdsNoAccount(() => told++)
    await account.restore()
    expect(told).toBe(1)
    localStorage.setItem('orden:session', 'session')
    await account.restore()
    expect(account.user).not.toBeNull()
    expect(told).toBe(1)
  })
  test('tells it when a session that never answered gives way to another account', async () => {
    localStorage.setItem('orden:session', 'unanswered-session')
    server.meFails = Infinity
    await restore()
    let told = 0
    account.holdsNoAccount(() => told++)
    await account.arrive('other-session', {
      user: { id: 'u2', email: 'other@example.com', name: null },
    })
    expect(told).toBe(1)
  })
  test('tells it too when a code signs in over a session that never answered', async () => {
    localStorage.setItem('orden:session', 'unanswered-session')
    server.meFails = Infinity
    await restore()
    let told = 0
    account.holdsNoAccount(() => told++)
    account.email = 'me@example.com'
    await account.verify('123456')
    expect(told).toBe(1)
  })
  test('does not tell it when a code signs the same account in again', async () => {
    localStorage.setItem('orden:session', 'unanswered-session')
    server.meFails = Infinity
    await restore()
    server.meFails = server.meCalls
    let told = 0
    account.holdsNoAccount(() => told++)
    account.email = 'me@example.com'
    await account.verify('123456')
    expect(account.user?.id).toBe('u1')
    expect(told).toBe(0)
  })
  test('forgets the old account when it answers while another one signs in', async () => {
    localStorage.setItem('orden:session', 'unanswered-session')
    server.meFails = Infinity
    await restore()
    server.meFails = server.meCalls
    let forgotten = 0
    account.forgetWithSession(() => forgotten++)
    const arriving = account.arrive('other-session', {
      user: { id: 'u2', email: 'other@example.com', name: null },
    })
    await account.recheck()
    await arriving
    expect(account.user?.id).toBe('u2')
    expect(forgotten).toBe(1)
  })
  test('forgets the old account it hears of while another one signs in', async () => {
    localStorage.setItem('orden:session', 'unanswered-session')
    server.meFails = Infinity
    await restore()
    server.meFails = server.meCalls
    let forgotten = 0
    account.forgetWithSession(() => forgotten++)
    await account.arrive('other-session', {
      user: { id: 'u2', email: 'other@example.com', name: null },
    })
    expect(account.user?.id).toBe('u2')
    expect(forgotten).toBe(1)
  })
  test('does not tell it when the session that never answered arrives as itself', async () => {
    localStorage.setItem('orden:session', 'session')
    server.meFails = Infinity
    await restore()
    let told = 0
    account.holdsNoAccount(() => told++)
    await account.arrive('session', { user: { id: 'u1', email: 'me@example.com', name: null } })
    expect(told).toBe(0)
  })
  test('holds no account for sure, so nothing it changes is owed to the one it signs in to', async () => {
    server.meIsAGuest = true
    localStorage.setItem('orden:session', 'guest-session')
    await account.restore()
    expect(account.noAccountForSure).toBe(true)
  })
  test('hands itself to the sign-in, so what a link lent it follows it in', async () => {
    server.meIsAGuest = true
    localStorage.setItem('orden:session', 'guest-session')
    await account.restore()
    expect(await account.verify('123456')).toBe(true)
    expect(server.handedOver).toBe('guest-session')
    expect(account.guest).toBeNull()
    expect(account.user?.email).toBe('me@example.com')
    expect(account.accountToken).toBe('session')
  })
  test('is not handed over by a sign-in that was nobody', async () => {
    expect(await account.verify('123456')).toBe(true)
    expect(server.handedOver).toBeNull()
  })
  test('arrives from a link rather than from a code, and asks nothing', async () => {
    await account.arrive('guest-session', { guest: { id: 'g1', name: 'iPhone lark' } })
    expect(account.signedIn).toBe(true)
    expect(localStorage.getItem('orden:session')).toBe('guest-session')
    expect(account.settling).toBe(false)
    expect(account.syncable).toBe(true)
  })
  test('holds syncing back when the link opened an account instead', async () => {
    await account.arrive('session', { user: { id: 'u1', email: 'ada@example.com', name: null } })
    expect(account.settling).toBe(true)
    expect(account.syncable).toBe(false)
    expect(account.accountToken).toBe('session')
  })
  test('opened as another account takes what was read for the last one with it', async () => {
    await account.verify('123456')
    account.settled()
    usage.limit = 1000
    usage.full = true
    connectors.freshToken = 'mcp-secret'
    await account.arrive('other-session', {
      user: { id: 'u2', email: 'ada@example.com', name: null },
    })
    expect(usage.limit).toBe(0)
    expect(usage.full).toBe(false)
    expect(connectors.freshToken).toBeNull()
    expect(account.user?.id).toBe('u2')
    expect(account.accountToken).toBe('other-session')
    expect(localStorage.getItem('orden:session')).toBe('other-session')
  })
  test('opened as the same account, or a guest signing in, keeps what was read', async () => {
    await account.verify('123456')
    account.settled()
    usage.limit = 1000
    await account.arrive('session', { user: { id: 'u1', email: 'me@example.com', name: null } })
    expect(usage.limit).toBe(1000)
    await account.signOut()
    await account.arrive('guest-session', { guest: { id: 'g1', name: 'iPhone lark' } })
    usage.limit = 500
    await account.arrive('session', { user: { id: 'u1', email: 'me@example.com', name: null } })
    expect(usage.limit).toBe(500)
  })
  test('is nobody again once the session is let go of', async () => {
    server.meIsAGuest = true
    localStorage.setItem('orden:session', 'guest-session')
    await account.restore()
    await account.signOut()
    expect(account.guest).toBeNull()
    expect(account.signedIn).toBe(false)
    expect(account.name).toBeNull()
  })
})
