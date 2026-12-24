import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  account,
  AccountOwed,
  api,
  ApiError,
  called,
  faceUrl,
  fromServer,
  heardSettings,
  readSeats,
  turnedDown,
  pictureCleaning,
} from '../src/api'
import { readPerson } from '../src/read'
import { elapse, memoryStorage } from './fakes'

const SRC = join(import.meta.dirname, '../src')
const HELD = [
  'archivedSpaces',
  'shortcuts',
  'preset',
  'hiddenKinds',
  'chatHours',
  'vim',
  'developer',
  'quietMarks',
] as const
const owing = (key: string, reset?: (owed: object) => void) => new AccountOwed(key, HELD, () => undefined, reset)
describe('the module stands on its own', () => {
  test('nothing under src reaches the sign-in sheet, the profile views or the sync engine', () => {
    const reaching = readdirSync(SRC)
      .filter((name) => !name.includes('.test.'))
      .filter((name) => /accounts-ui|sync-client/.test(readFileSync(join(SRC, name), 'utf8')))
    expect(reaching).toEqual([])
  })
  test('loads signed out: no token, nobody, no spaces', () => {
    expect(account.signedIn).toBe(false)
    expect(account.me).toBeNull()
    expect(account.name).toBeNull()
    expect(account.spaces).toEqual([])
  })
})
describe('a person', () => {
  test('is called by the name chosen, else by the part of the address before the @', () => {
    expect(called({ name: ' Ada ', email: 'ada@example.org' })).toBe('Ada')
    expect(called({ name: null, email: 'ada@example.org' })).toBe('ada')
    expect(called({ name: '', email: 'nobody' })).toBe('nobody')
  })
  test('is read from the server with only the fields that are shaped right', () => {
    const hash = 'a'.repeat(64)
    const read = readPerson({
      id: 'u1',
      name: 'Ada',
      avatar: { s: hash, l: hash },
      pronouns: 7,
      status: { emoji: 'x', text: 'away', until: 'soon' },
      presence: 'busy',
    })
    expect(read).toEqual({
      id: 'u1',
      name: 'Ada',
      avatar: { s: hash, l: hash },
      bio: null,
      status: { emoji: 'x', text: 'away', until: null, quiet: false },
      zone: null,
      presence: 'offline',
    })
    expect(read).not.toHaveProperty('pronouns')
    expect(readPerson({ id: 'u1' })).toBeNull()
    expect(readPerson({ id: 'u2', name: 'B', avatar: { s: 'short', l: hash } })?.avatar).toBeNull()
  })
  test('has a face address only for a real hash', () => {
    expect(faceUrl('b'.repeat(64))).toMatch(/\/i\/b{64}\.webp$/)
    expect(faceUrl('../etc')).toBeNull()
    expect(faceUrl(null)).toBeNull()
  })
})
describe('a picture for a face', () => {
  test('loses its metadata by its container, and anything unknown is no picture of this app', async () => {
    const { withoutMetadata } = await pictureCleaning()
    const jpegPlain = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xd9])
    const jpegExif = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 2, 0xff, 0xda, 0, 2, 0xff, 0xd9])
    expect(withoutMetadata(jpegPlain)).toEqual(jpegPlain)
    expect(withoutMetadata(jpegExif)).toEqual(jpegPlain)
    expect(withoutMetadata(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})
describe('a call to the account service', () => {
  test('a refusal from the server is one it said itself only when it carries an error', () => {
    expect(fromServer(new ApiError(401, 'no', { error: 'no' }))).toBe(true)
    expect(fromServer(new ApiError(500, 'down'))).toBe(false)
    expect(fromServer(new Error('no'))).toBe(false)
  })
  test.each([
    [400, true],
    [403, true],
    [404, true],
    [409, true],
    [413, true],
    [401, false],
    [408, false],
    [425, false],
    [429, false],
    [500, false],
    [503, false],
    [507, false],
  ])('a %i ends a change only in the words of the account: %s', (status, ends) => {
    expect(turnedDown(new ApiError(status, 'no', { error: 'no' }))).toBe(ends)
    expect(turnedDown(new ApiError(status, 'no', '<html>'))).toBe(false)
  })
})
describe('the places in a shared space', () => {
  test('are read as a whole count used out of the most it holds, and nothing else', () => {
    expect(readSeats({ used: 3, most: 10 })).toEqual({ used: 3, most: 10 })
    expect(readSeats({ used: 12, most: 10 })).toEqual({ used: 12, most: 10 })
    expect(readSeats(null)).toBeNull()
    expect(readSeats(undefined)).toBeNull()
    expect(readSeats({ used: 3 })).toBeNull()
    expect(readSeats({ used: -1, most: 10 })).toBeNull()
    expect(readSeats({ used: 1.5, most: 10 })).toBeNull()
    expect(readSeats({ used: 0, most: 0 })).toBeNull()
  })
})
describe('what a module keeps for an account', () => {
  test('is let go of when another account arrives in place, as on sign-out, and kept for the same account', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    const cleared: string[] = []
    account.forgetWithSession((how) => cleared.push(how))
    const ada = { id: 'ua', email: 'ada@example.org', name: 'Ada' }
    await account.arrive('first', { user: ada })
    await account.arrive('again', { user: ada })
    expect(cleared).toEqual([])
    await account.arrive('other', { user: { id: 'ub', email: 'bo@example.org', name: 'Bo' } })
    expect(cleared).toEqual(['expired'])
    await account.signOut()
    expect(cleared).toEqual(['expired', 'told'])
    expect(account.signedIn).toBe(false)
    vi.unstubAllGlobals()
  })
  test('is told how it ended, a deleted account only by deleting it, and which account it was (lxorb/orden-issues#2158, #2175)', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    const told: [string, string | null][] = []
    account.forgetWithSession((how, user) => told.push([how, user]))
    const ada = { id: 'ua', email: 'ada@example.org', name: 'Ada' }
    for (const how of ['told', 'deleted'] as const) {
      await account.arrive(how, { user: ada })
      await account.signOut(how)
    }
    expect(told).toEqual([
      ['told', 'ua'],
      ['deleted', 'ua'],
    ])
    vi.unstubAllGlobals()
  })
})
describe('the account across windows', () => {
  const shared = new EventTarget()
  const kept = new Map<string, string>()
  const user = { id: 'uw', email: 'win@example.org', name: 'Win' }
  const queues = new Map<string, Promise<unknown>>()
  const locks = {
    request: (name: string, work: () => Promise<unknown>) => {
      const turn = (queues.get(name) ?? Promise.resolve()).then(work)
      queues.set(
        name,
        turn.catch(() => undefined),
      )
      return turn
    },
  }
  let letGo: () => void = () => undefined
  function asking() {
    kept.set('orden:unsettled', user.id)
    void locks.request('orden:settling', () => new Promise<void>((done) => (letGo = done)))
  }
  function signedInThere() {
    kept.set('orden:session', 'from-elsewhere')
    shared.dispatchEvent(Object.assign(new Event('storage'), { key: 'orden:session' }))
  }
  beforeEach(() => {
    kept.clear()
    queues.clear()
    vi.stubGlobal('localStorage', memoryStorage(kept))
    vi.stubGlobal('window', shared)
    vi.stubGlobal('navigator', { locks })
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const token = (init.headers as Record<string, string> | undefined)?.authorization
      return url.endsWith('/v1/me') && token === 'Bearer from-elsewhere'
        ? Promise.resolve(new Response(JSON.stringify({ user })))
        : Promise.reject(new Error('offline'))
    })
  })
  afterEach(async () => {
    letGo()
    await account.signOut()
    account.settleWith(() => Promise.resolve())
    vi.unstubAllGlobals()
  })
  test('a sign-in in another window signs this window in too, without a reload', async () => {
    await account.restore()
    expect(account.signedIn).toBe(false)
    signedInThere()
    await vi.waitFor(() => expect(account.user?.id).toBe('uw'))
    expect(account.signedIn).toBe(true)
    await vi.waitFor(() => expect(account.syncable).toBe(true))
  })
  test('while the window that signed in still asks how to meet this device’s notes, this one does not sync', async () => {
    await account.restore()
    asking()
    signedInThere()
    await vi.waitFor(() => expect(account.signedIn).toBe(true))
    await new Promise((done) => setTimeout(done, 20))
    expect(account.syncable).toBe(false)
    kept.delete('orden:unsettled')
    letGo()
    await vi.waitFor(() => expect(account.syncable).toBe(true))
  })
  test('if that window goes before it was answered, this one asks instead, and only it', async () => {
    let asked = 0
    account.settleWith(() => {
      asked++
      account.settled()
      return Promise.resolve()
    })
    await account.restore()
    asking()
    signedInThere()
    await vi.waitFor(() => expect(account.signedIn).toBe(true))
    expect(asked).toBe(0)
    letGo()
    await vi.waitFor(() => expect(account.syncable).toBe(true))
    expect(asked).toBe(1)
    expect(kept.has('orden:unsettled')).toBe(false)
  })
  test('a window opened again while another still asks waits for that answer too', async () => {
    asking()
    kept.set('orden:session', 'from-elsewhere')
    await account.restore()
    await vi.waitFor(() => expect(account.signedIn).toBe(true))
    await new Promise((done) => setTimeout(done, 20))
    expect(account.syncable).toBe(false)
    kept.delete('orden:unsettled')
    letGo()
    await vi.waitFor(() => expect(account.syncable).toBe(true))
  })
})
describe('a list or a map kept on the account', () => {
  const server = {
    settings: {} as Record<string, unknown>,
    offline: false,
    asked: 0,
    held: null as Promise<void> | null,
    loses: false,
  }
  const kept = new Map<string, string>()
  beforeEach(() => {
    kept.clear()
    Object.assign(server, { settings: {}, offline: false, asked: 0, held: null, loses: false })
    vi.stubGlobal('localStorage', memoryStorage(kept))
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (server.offline || !url.endsWith('/v1/settings')) throw new Error('offline')
      if (init.method === 'PATCH' && typeof init.body === 'string') {
        server.asked++
        await server.held
        Object.assign(server.settings, JSON.parse(init.body))
        if (server.loses) throw new Error('offline')
      }
      return new Response(JSON.stringify({ settings: structuredClone(server.settings) }))
    })
    account.token = 'token'
    account.user = { id: 'u1', email: 'ada@example.org', name: 'Ada' }
  })
  afterEach(() => {
    account.token = null
    account.user = null
    vi.unstubAllGlobals()
  })
  function heard(settings: Record<string, unknown>) {
    server.settings = structuredClone(settings)
    owing('orden:test-owed-heard').receive(settings)
  }
  test('is never undone in one item by another device changing another', async () => {
    server.settings.archivedSpaces = ['a', 'b']
    await api.saveSettings('token', { archivedSpaces: ['a', 'c'] }, { archivedSpaces: ['a'] })
    expect(server.settings.archivedSpaces).toEqual(['a', 'b', 'c'])
  })
  test('loses only what this device took out, never what the other added', async () => {
    server.settings.archivedSpaces = ['a', 'b', 'd']
    await api.saveSettings('token', { archivedSpaces: ['a'] }, { archivedSpaces: ['a', 'b'] })
    expect(server.settings.archivedSpaces).toEqual(['a', 'd'])
  })
  test('in a map keeps the other device’s keys beside this one’s', async () => {
    const was = { shortcuts: { save: 'Mod-s', find: 'Mod-f' } }
    server.settings.shortcuts = { save: 'Mod-s', find: 'Mod-f', open: 'Mod-o' }
    await api.saveSettings('token', { shortcuts: { find: 'Mod-Shift-f' } }, was)
    expect(server.settings.shortcuts).toEqual({ find: 'Mod-Shift-f', open: 'Mod-o' })
  })
  test.each<[string, () => Promise<unknown>]>([
    ['nothing else asks the account', () => Promise.resolve()],
    ['the account is read', () => api.settings('token')],
    [
      'another store takes its own',
      () => Promise.resolve(new AccountOwed('orden:test-owed-other', ['vim'], () => undefined).receive({ vim: true })),
    ],
    [
      'another store sends its own',
      () => {
        const other = new AccountOwed('orden:test-owed-other', ['vim'], () => undefined)
        other.send({ vim: true })
        return other.settle(account.me!)
      },
    ],
  ])('changed on another device and then here, while %s, holds both changes', async (_, meanwhile) => {
    let mine: Record<string, unknown> = {}
    const owed = new AccountOwed('orden:test-owed-keys', ['shortcuts'], ({ shortcuts }) => (mine = shortcuts ?? {}))
    server.settings = { shortcuts: { save: 'Mod-s', close: 'Mod-w' } }
    owed.receive(structuredClone(server.settings))
    server.settings.shortcuts = { save: 'Mod-s', close: 'Mod-w', find: 'Mod-f' }
    await meanwhile()
    owed.send({ shortcuts: { save: 'Mod-s', open: 'Mod-o' } })
    await owed.settle(account.me!)
    expect(server.settings.shortcuts).toEqual({ save: 'Mod-s', find: 'Mod-f', open: 'Mod-o' })
    expect(mine).toEqual(server.settings.shortcuts)
  })
  test('chosen offline as it already was does not keep out what another device chose since', () => {
    const owed = owing('orden:test-owed-same')
    owed.receive({ preset: 'orden' })
    server.offline = true
    owed.send({ preset: 'orden' })
    expect(owed.receive({ preset: 'vscode' })).toBe(true)
  })
  test('changed and saved while the account was read is not put back by that reading', async () => {
    const owed = owing('orden:test-owed-read')
    const asked = owed.sends
    owed.send({ vim: true })
    await owed.settle(account.me!)
    expect(owed.standing).toBe(false)
    expect(owed.take({ vim: false }, asked)).toBe(false)
  })
  test('changed offline and sent after a reload read newer settings still keeps the other device’s change', async () => {
    const taken: unknown[] = []
    const owed = new AccountOwed('orden:test-owed-settings', ['archivedSpaces'], (all) =>
      taken.push(all.archivedSpaces),
    )
    owed.receive({ archivedSpaces: ['a'] })
    server.offline = true
    owed.send({ archivedSpaces: ['a', 'c'] })
    await owed.settle(account.me!)
    expect(owed.standing).toBe(true)
    server.offline = false
    server.settings = { archivedSpaces: ['a', 'b'] }
    await api.settings('token')
    await owed.settle(account.me!)
    expect(server.settings.archivedSpaces).toEqual(['a', 'b', 'c'])
    expect(taken).toEqual([['a'], ['a', 'b', 'c']])
    expect(heardSettings()?.archivedSpaces).toEqual(['a', 'b', 'c'])
    expect(owed.standing).toBe(false)
  })
  test('sent beside a change of this device’s own does not overwrite what it did not change', async () => {
    const was = { shortcuts: { save: 'Mod-s' }, preset: 'orden' }
    server.settings.shortcuts = { save: 'Mod-s', find: 'Mod-f' }
    await api.saveSettings('token', { ...was, preset: 'vscode' }, was)
    expect(server.settings).toEqual({ shortcuts: { save: 'Mod-s', find: 'Mod-f' }, preset: 'vscode' })
  })
  const FIRST = { preset: 'orden', shortcuts: { save: 'Mod-s', find: 'Mod-f' }, archivedSpaces: ['a'] }
  const CHANGED = { preset: 'vscode', shortcuts: { save: 'Mod-x', find: 'Mod-f' }, archivedSpaces: ['b'] }
  const BACK = { ...FIRST, shortcuts: { save: 'Mod-s', find: 'Mod-g' } }
  test('changed back in this window or another while the change is on its way is changed back on the account (lxorb/orden-issues#2633)', async () => {
    heard(FIRST)
    const [here, there] = [owing('orden:test-owed-back'), owing('orden:test-owed-back')]
    let free: () => void = () => undefined
    server.held = new Promise((resolve) => (free = resolve))
    here.send(CHANGED)
    await vi.waitFor(() => expect(server.asked).toBe(1))
    there.send(BACK)
    const waiting = async () => (await navigator.locks.query()).pending?.map(({ name }) => name)
    await vi.waitFor(async () => expect(await waiting()).toEqual(['orden:test-owed-back:u1']))
    expect(server.asked).toBe(1)
    free()
    await vi.waitFor(() => expect(there.standing).toBe(false))
    expect(server.settings).toEqual(BACK)
  })
  async function answerLost(first: Record<string, unknown>, change: Record<string, unknown>) {
    heard(first)
    server.loses = true
    const before = owing('orden:test-owed-lost')
    before.send(change)
    await vi.waitFor(() => expect(server.settings).toEqual(change))
    await navigator.locks.request('orden:test-owed-lost:u1', () => undefined)
    expect(before.standing).toBe(true)
    server.loses = false
    return owing('orden:test-owed-lost')
  }
  test('changed back after the answer to the change was lost is changed back on the account, beside what another device added (lxorb/orden-issues#2633)', async () => {
    const owed = await answerLost(FIRST, CHANGED)
    server.settings.archivedSpaces = ['b', 'c']
    owed.send(BACK)
    await owed.settle(account.me!)
    expect(server.settings).toEqual({ ...BACK, archivedSpaces: ['c', 'a'] })
    expect(owed.standing).toBe(false)
  })
  test('emptied and then filled in part after the answer was lost is whole on the account (lxorb/orden-issues#2633)', async () => {
    const hours = { days: [1, 2], from: 8, to: 17 }
    const owed = await answerLost({ hiddenKinds: ['x', 'y'], chatHours: hours }, { hiddenKinds: null, chatHours: null })
    const filled = { hiddenKinds: ['x'], chatHours: { ...hours, to: 18 } }
    owed.send(filled)
    await owed.settle(account.me!)
    expect(server.settings).toEqual(filled)
  })
  test('changed back before the account is known again is changed back on the account (lxorb/orden-issues#2633)', async () => {
    const owed = await answerLost(FIRST, CHANGED)
    const { user } = account
    account.user = null
    owed.send(BACK)
    account.user = user
    await owed.settle(account.me!)
    expect(server.settings).toEqual(BACK)
    expect(owed.standing).toBe(false)
  })
})
describe('settings owed when the account signs out', () => {
  const accounts: Record<string, Record<string, unknown>> = { alice: {}, bob: {} }
  const kept = new Map<string, string>()
  let offline = false
  beforeEach(() => {
    kept.clear()
    accounts.alice = {}
    accounts.bob = {}
    offline = false
    vi.stubGlobal('localStorage', memoryStorage(kept))
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const who = (init.headers as Record<string, string> | undefined)?.authorization?.replace('Bearer ', '') ?? ''
      const settings = accounts[who]
      if (offline || !url.endsWith('/v1/settings') || !settings) return Promise.reject(new Error('offline'))
      if (init.method === 'PATCH' && typeof init.body === 'string') Object.assign(settings, JSON.parse(init.body))
      return Promise.resolve(new Response(JSON.stringify({ settings })))
    })
  })
  afterEach(() => {
    account.token = null
    account.user = null
    vi.unstubAllGlobals()
  })
  function as(who: string) {
    account.token = who
    account.user = { id: who, email: `${who}@example.org`, name: who }
  }
  test('reach that account the next time it signs in, and never another', async () => {
    const owed = owing('orden:test-owed-leaving')
    as('alice')
    offline = true
    owed.send({ developer: true, quietMarks: true })
    await owed.settle(account.me!)
    expect(owed.standing).toBe(true)
    await account.signOut()
    offline = false
    as('bob')
    expect(owed.standing).toBe(false)
    await owed.settle(account.me!)
    expect(accounts.bob).toEqual({})
    await account.signOut()
    as('alice')
    expect(owed.standing).toBe(true)
    await owed.settle(account.me!)
    expect(accounts.alice).toEqual({ developer: true, quietMarks: true })
    expect(owed.standing).toBe(false)
  })
  test('another account signing in does not take on the last account’s local settings, and the last one gets its own back', async () => {
    let reset = 0
    const owed = owing('orden:test-owed-held', () => reset++)
    as('alice')
    await owed.settle(account.me!)
    expect(reset).toBe(0)
    await account.signOut()
    as('bob')
    await owed.settle(account.me!)
    expect(reset).toBe(1)
    await owed.settle(account.me!)
    expect(reset).toBe(1)
    await account.signOut()
    as('alice')
    await owed.settle(account.me!)
    expect(reset).toBe(2)
  })
  test('a store put back for the account that signs in starts from what that account still owes', async () => {
    const given: unknown[] = []
    const owed = owing('orden:test-owed-given', (patch) => given.push(patch))
    offline = true
    as('alice')
    await owed.settle(account.me!)
    owed.send({ vim: true })
    await account.signOut()
    as('bob')
    await owed.settle(account.me!)
    await account.signOut()
    offline = false
    as('alice')
    await owed.settle(account.me!)
    expect(given).toEqual([{}, { vim: true }])
    expect(accounts.alice).toEqual({ vim: true })
  })
  test('a change one account still owes is kept beside what another then owes', async () => {
    const owed = owing('orden:test-owed-two')
    offline = true
    as('alice')
    owed.send({ vim: true })
    await account.signOut()
    as('bob')
    owed.send({ preset: 'vscode' })
    offline = false
    await owed.settle(account.me!)
    expect(accounts.bob).toEqual({ preset: 'vscode' })
    await account.signOut()
    as('alice')
    await owed.settle(account.me!)
    expect(accounts.alice).toEqual({ vim: true })
  })
})
describe('the account a sign-in leaves', () => {
  const user = { id: 'uv', email: 'ver@example.org', name: 'Ver' }
  let reached = true
  beforeEach(() => {
    reached = true
    vi.stubGlobal('localStorage', memoryStorage())
    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('/v1/auth/verify'))
        return Promise.resolve(new Response(JSON.stringify({ token: 'coded', user })))
      if (reached && url.endsWith('/v1/me'))
        return Promise.resolve(new Response(JSON.stringify({ user: { ...user, syncVersion: 2 } })))
      return Promise.reject(new Error('offline'))
    })
  })
  afterEach(async () => {
    await account.signOut()
    vi.unstubAllGlobals()
  })
  test('carries the sync version /v1/me gives, through a code', async () => {
    account.email = 'ver@example.org'
    expect(await account.verify('123456')).toBe(true)
    expect(account.user?.syncVersion).toBe(2)
  })
  test('and asks again for it when /v1/me could not be reached', async () => {
    vi.useFakeTimers()
    reached = false
    await account.arrive('coded', { user })
    expect(account.user?.syncVersion).toBeUndefined()
    reached = true
    await elapse(60_000)
    expect(account.user?.syncVersion).toBe(2)
    vi.useRealTimers()
  })
  test('and through a link or a token handed over', async () => {
    await account.arrive('coded', { user })
    expect(account.user?.syncVersion).toBe(2)
  })
})
