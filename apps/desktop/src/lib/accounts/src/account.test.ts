import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import type { RemoteSpace } from './routes'

const OFFLINE = 'offline'
const US = { user: { id: 'u1', email: 'me@example.com', name: null } }
const OTHER = { user: { id: 'u2', email: 'other@example.com', name: null } }
const GUEST = { guest: { id: 'g1', name: 'Windows wren' } }
type Said = [number, unknown] | typeof OFFLINE
const server = {
  asked: [] as string[],
  body: null as unknown,
  me: (): Said | Promise<Said> => [200, US],
  rename: (): Said | Promise<Said> => [200, US],
  profile: (): Said | Promise<Said> => [200, { profile: {} }],
  people: (): Said | Promise<Said> => [200, { people: [] }],
  nicks: (): Said => [200, { nicks: {} }],
  code: (): Said => [200, { resendIn: 30 }],
  verify: (): Said | Promise<Said> => [200, { token: 'session', ...US }],
  chats: (): Said | Promise<Said> => [200, {}],
  spaces: (): Said | Promise<Said> => [200, { spaces: [], deleted: [] }],
}
const usual = { ...server }
const kept = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(kept))
vi.stubGlobal('window', new EventTarget())
vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
  const { pathname } = new URL(url)
  server.asked.push(pathname)
  if (typeof init.body === 'string') server.body = JSON.parse(init.body)
  const answers: Record<string, () => Said | Promise<Said>> = {
    '/v1/me': init.method === 'PATCH' ? server.rename : server.me,
    '/v2/me/profile': server.profile,
    '/v2/people': server.people,
    '/v2/spaces/s/nicks': server.nicks,
    '/v1/auth/code': server.code,
    '/v1/auth/verify': server.verify,
    '/v1/spaces': server.spaces,
    '/v2/chats/spaces/s': server.chats,
  }
  const said = await (answers[pathname]?.() ?? [200, {}])
  if (said === OFFLINE) throw new TypeError('offline')
  return new Response(typeof said[1] === 'string' ? said[1] : JSON.stringify(said[1]), { status: said[0] })
})
let account: typeof import('./account.svelte').account
const askedMe = () => server.asked.filter((one) => one === '/v1/me').length
const saved = () => kept.get('orden:session') ?? null
async function launch() {
  vi.resetModules()
  await (await import('./client')).warmCalls()
  ;({ account } = await import('./account.svelte'))
  account.form.email = 'me@example.com'
}
beforeEach(async () => {
  kept.clear()
  Object.assign(server, usual, { asked: [], body: null })
  await launch()
}, 120_000)
async function onClock(work: () => Promise<void>) {
  vi.useFakeTimers()
  try {
    await work()
  } finally {
    vi.useRealTimers()
  }
}
const restored = (session: string) =>
  onClock(async () => {
    kept.set('orden:session', session)
    const restoring = account.restore()
    await vi.advanceTimersByTimeAsync(10_000)
    await restoring
  })
async function offlineAs(who: { user?: typeof US.user } = US) {
  const { user } = who
  if (user) kept.set('orden:account-known', JSON.stringify({ token: 'unanswered', who: user.id, known: user }))
  server.me = () => OFFLINE
  await restored('unanswered')
}
function forgetting() {
  const told: (string | null)[] = []
  account.forgetWithSession((_how, user) => told.push(user))
  return told
}
describe('signing in with a code', () => {
  test('asks for one code however often it is pressed, and counts down to the next once a second', () =>
    onClock(async () => {
      await Promise.all([account.form.requestCode(), account.form.requestCode()])
      expect(server.asked).toEqual(['/v1/auth/code'])
      expect(account.form.step).toBe('code')
      await vi.advanceTimersByTimeAsync(5000)
      await account.form.requestCode()
      expect(account.form.resend.left).toBe(30)
      await vi.advanceTimersByTimeAsync(5000)
      expect(account.form.resend.left).toBe(25)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(account.form.resend.left).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
    }))
  test('a refused code stays on the code with something to read', async () => {
    account.form.askForCode('me@example.com', 0)
    server.verify = () => [400, { error: 'that code is not right' }]
    expect(await account.form.verify('000000')).toBe(false)
    expect(account).toMatchObject({ signedIn: false, form: { step: 'code', error: 'that code is not right' } })
    expect(saved()).toBeNull()
  })
  test('an accepted one signs in and holds syncing back until the notes here are settled', async () => {
    expect(await account.form.verify('123456')).toBe(true)
    expect(account).toMatchObject({ signedIn: true, settling: { on: true }, syncable: false, form: { staying: false } })
    expect(saved()).toBe('session')
    account.settling.done()
    expect(account.syncable).toBe(true)
  })
  test('one that cancelled a pending deletion says so and forgets the day kept here, until signed out', async () => {
    kept.set('orden:leaving', 'kept')
    await account.form.verify('123456')
    expect(kept.has('orden:leaving')).toBe(true)
    server.verify = () => [200, { token: 'session', ...US, deletionCancelled: true }]
    await account.form.verify('123456')
    expect(account.form.staying).toBe(true)
    expect(kept.has('orden:leaving')).toBe(false)
    await account.signOut()
    expect(account.form.staying).toBe(false)
  })
  test('hands a guest’s session over, so what a link lent follows, and nothing when nobody was here', async () => {
    await account.form.verify('123456')
    expect(server.body).not.toHaveProperty('guest')
    await account.signOut()
    server.me = () => [200, GUEST]
    await restored('guest-session')
    await account.form.verify('123456')
    expect(server.body).toMatchObject({ guest: 'guest-session' })
    expect(account.guest).toBeNull()
    expect(account.user?.id).toBe('u1')
  })
  test('in one window, a guest is known as that account in another that the server turns away meanwhile', async () => {
    server.me = () => [200, GUEST]
    await restored('guest-session')
    const joining = account
    await launch()
    await restored('guest-session')
    let answer = (_said: Said): void => undefined
    const said = new Promise<Said>((done) => (answer = done))
    Object.assign(server, { me: (): Said => [401, { error: 'sign in first' }], verify: () => said })
    const joined = joining.form.verify('123456')
    await vi.waitFor(() => expect(server.asked).toContain('/v1/auth/verify'))
    const asked = account.recheck()
    answer([200, { token: 'session', ...US }])
    await Promise.all([joined, asked])
    expect(account.signedIn).toBe(false)
    expect(account.ownerNow('guest:g1')).toBe('u1')
    expect(saved()).toBe('session')
  })
})
test('a new name keeps the picture and the rest of the profile', async () => {
  await account.form.verify('123456')
  const face = { s: 'a'.repeat(64), l: 'b'.repeat(64) }
  account.user = { ...US.user, avatar: face, bio: 'Writes things' }
  server.me = () => OFFLINE
  server.rename = () => [200, { user: { ...US.user, name: 'Ada' } }]
  await account.rename('Ada')
  expect(account.user).toMatchObject({ name: 'Ada', avatar: face, bio: 'Writes things' })
})
test('what was asked before a change was done never puts back what it changed', async () => {
  await account.form.verify('123456')
  const answers: ((said: Said) => void)[] = []
  const held = () => new Promise<Said>((done) => answers.push(done))
  const asked = (count: number) => vi.waitFor(() => expect(answers).toHaveLength(count))
  const called = (name: string): Said => [200, { user: { ...US.user, name } }]
  Object.assign(server, { me: held, rename: held })
  const before = account.reread()
  await asked(1)
  const renaming = account.rename('Ada')
  await asked(2)
  const during = account.reread()
  await asked(3)
  answers[2]?.(called('Old'))
  await during
  answers[1]?.(called('Ada'))
  await renaming
  answers[0]?.(called('Old'))
  await before
  expect(account.user?.name).toBe('Ada')
  await asked(4)
  answers[3]?.(called('Ada L.'))
  await vi.waitFor(() => expect(account.user?.name).toBe('Ada L.'))
})
test('a wished availability shows at once, goes when it failed, and is never laid over the next account', async () => {
  await account.form.verify('123456')
  account.user = { ...US.user, availability: 'online' }
  const answers: ((said: Said) => void)[] = []
  const asked = (count: number) => vi.waitFor(() => expect(answers).toHaveLength(count))
  server.me = () => OFFLINE
  server.profile = () => new Promise<Said>((done) => answers.push(done))
  const { chooseAvailability } = await import('../../profiles/src/api')
  const choose = (one: 'away' | 'dnd') => chooseAvailability(one).catch(() => undefined)
  const choices = [choose('away'), choose('dnd')]
  expect(account.user.availability).toBe('dnd')
  const failsAt = async (at: number) => {
    await asked(at)
    answers[at - 1]?.(OFFLINE)
  }
  await failsAt(1)
  await failsAt(2)
  await choices[0]
  expect(account.user.availability).toBe('dnd')
  await failsAt(3)
  await failsAt(4)
  await choices[1]
  expect(account.user.availability).toBe('online')
  void choose('away')
  await account.signOut()
  server.verify = () => [200, { token: 'other', ...OTHER }]
  await account.form.verify('123456')
  expect(account.user.id).toBe('u2')
  expect(account.user.availability).toBeUndefined()
})
test('an answer about a person never puts an older one back', async () => {
  await account.form.verify('123456')
  const answers: ((said: Said) => void)[] = []
  server.people = () => new Promise<Said>((done) => answers.push(done))
  const called = (name: string): Said => [200, { people: [{ id: 'u2', name }] }]
  const { people } = await import('../../profiles/src/api')
  people.of('u2')
  await vi.waitFor(() => expect(answers).toHaveLength(1))
  people.refresh({ ids: ['u2'] })
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  answers[1]?.(called('New'))
  await vi.waitFor(() => expect(people.of('u2')?.name).toBe('New'))
  answers[0]?.(called('Old'))
  await new Promise((done) => setTimeout(done, 20))
  expect(people.of('u2')?.name).toBe('New')
})
test('whoever is shown has the name and the nickname the account holds now, though no message told of the change', async () => {
  await account.form.verify('123456')
  const called = (name: string, nick: string) =>
    Object.assign(server, {
      people: (): Said => [200, { people: ['u2', 'u3'].map((id) => ({ id, name })) }],
      nicks: (): Said => [200, { nicks: { u3: nick } }],
    })
  const { people } = await import('../../profiles/src/api')
  const names = () => [people.called('u2', 's'), people.called('u3', 's')]
  called('Old', 'Oldie')
  names()
  await vi.waitFor(() => expect(names()).toEqual(['Old', 'Oldie']))
  called('New', 'Newie')
  const stop = people.watch({ ids: ['u2', 'u3'], space: 's' })
  await vi.waitFor(() => expect(names()).toEqual(['New', 'Newie']))
  stop()
})
test('an answer about the spaces never puts an older one back', async () => {
  await account.form.verify('123456')
  const answer = (name: string): Said => [200, { spaces: [{ id: 's', name }], deleted: [] }]
  let late: (said: Said) => void = () => undefined
  server.spaces = () => new Promise<Said>((done) => (late = done))
  const older = account.loadSpaces()
  await vi.waitFor(() => expect(server.asked.at(-1)).toBe('/v1/spaces'))
  const answersLate = late
  server.spaces = () => answer('New')
  await account.loadSpaces()
  answersLate(answer('Old'))
  await older
  expect(account.spaces.map((one) => one.name)).toEqual(['New'])
})
test('the chats of a space stay as they were turned until the account has answered since', async () => {
  await account.form.verify('123456')
  const answer = (chats: boolean) => (): Said => [200, { spaces: [{ id: 's', name: 'S', chats }], deleted: [] }]
  server.spaces = answer(false)
  await account.loadSpaces()
  server.spaces = () => OFFLINE
  await account.turnChats('s', true)
  expect(account.chatSpaces).toEqual(['s'])
  server.spaces = answer(false)
  await account.loadSpaces()
  expect(account.chatSpaces).toEqual([])
})
test('of two choices for the chats of a space the later one shows, whichever is answered first', async () => {
  await account.form.verify('123456')
  account.spaces = [{ id: 's', name: 'S', chats: true } as RemoteSpace]
  Object.assign(account, { listed: true })
  const answers: ((said: Said) => void)[] = []
  Object.assign(server, { chats: () => new Promise<Said>((done) => answers.push(done)), spaces: () => OFFLINE })
  const turned = [account.turnChats('s', true), account.turnChats('s', false)]
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  answers[1]?.([200, {}])
  await turned[1]
  expect(account.chatSpaces).toEqual([])
  answers[0]?.([200, {}])
  await turned[0]
  expect(account.chatSpaces).toEqual([])
})
test('a nickname taken back is gone from my own messages at once', async () => {
  await account.form.verify('123456')
  account.user = { ...US.user, name: 'Me' }
  const { people } = await import('../../profiles/src/api')
  people.nicknames = { s: { u1: 'Ada' } }
  expect(people.called('u1', 's')).toBe('Me')
})
test('signing out forgets the session, and a listing of its spaces that comes back later is not kept', async () => {
  await account.form.verify('123456')
  account.settling.done()
  let release: (said: Said) => void = () => undefined
  server.spaces = () => new Promise<Said>((done) => (release = done))
  const loading = account.loadSpaces().catch(() => undefined)
  await vi.waitFor(() => expect(server.asked.at(-1)).toBe('/v1/spaces'))
  await account.signOut()
  release([200, { spaces: [{ id: 's1', name: 'Theirs' }], deleted: [] }])
  await loading
  expect(account).toMatchObject({ signedIn: false, token: null, name: null, spaces: [], listed: false })
  expect(saved()).toBeNull()
})
test('a sign-out asked for ends the very session it was asked in, once what it waits for is done', async () => {
  await account.form.verify('123456')
  let end: () => undefined = () => undefined
  account.leavesThrough((over) => {
    end = over
    return Promise.resolve()
  })
  await account.signOut('asked')
  expect(saved()).toBe('session')
  server.verify = () => [200, { token: 'other', ...OTHER }]
  await account.form.verify('123456')
  end()
  expect([account.user?.id, saved()]).toEqual(['u2', 'other'])
  await account.signOut('asked')
  end()
  expect([account.signedIn, saved()]).toEqual([false, null])
})
test('a deletion that stopped halfway is finished as one by the next start', async () => {
  await account.form.verify('123456')
  let held = new Map<string, string>()
  account.forgetWithSession(() => (held = new Map(kept)))
  await account.signOut('deleted')
  for (const [key, text] of held) kept.set(key, text)
  server.me = () => [401, { error: 'sign in first' }]
  await launch()
  const ends: (string | null)[] = []
  account.forgetWithSession((how, user) => ends.push(how, user))
  await account.restore()
  expect(ends).toEqual(['deleted', US.user.id])
  expect(saved()).toBeNull()
})
test('what is written down about somebody who leaves is written before their session goes, which goes whatever happens', async () => {
  await account.form.verify('123456')
  const found: (string | null)[] = []
  account.forgetWithSession((_how, _user, here) => {
    found.push(here ? saved() : null)
    throw new Error('the disk is full')
  })
  await expect(account.signOut()).rejects.toThrow('the disk is full')
  expect(found).toEqual(['session'])
  expect(saved()).toBeNull()
  expect(account.signedIn).toBe(false)
})
test('the status choice shows only with a space that has chats and somebody else in it (lxorb/orden-issues#1928)', () => {
  const shown = (chats: boolean, people: string[]) => {
    account.spaces = [{ id: 's', chats, people } as unknown as RemoteSpace]
    return account.statusShown
  }
  expect([shown(true, []), shown(false, ['u2']), shown(true, ['u3'])]).toEqual([false, false, true])
})
describe('restoring a session', () => {
  test('has its token before the account answers, and signs in once it can be reached, asked no more after', () =>
    onClock(async () => {
      kept.set('orden:session', 'session')
      server.me = () => OFFLINE
      const restoring = account.restore()
      await account.looked
      expect(account).toMatchObject({ token: 'session', signedIn: false })
      await vi.advanceTimersByTimeAsync(10_000)
      await restoring
      expect(saved()).toBe('session')
      server.me = () => [200, { user: { ...US.user, nicks: {} } }]
      await vi.advanceTimersByTimeAsync(5 * 60_000)
      expect(account.user?.id).toBe('u1')
      const asked = askedMe()
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(askedMe()).toBe(asked)
    }))
  test('is asked again after an answer that a change has overtaken, though the line went away just then', () =>
    onClock(async () => {
      kept.set('orden:session', 'session')
      const answers: ((said: Said) => void)[] = []
      server.me = () => new Promise((done) => answers.push(done))
      server.rename = () => OFFLINE
      const restoring = account.restore()
      await vi.advanceTimersByTimeAsync(0)
      const renaming = account.rename('Ada').catch(() => undefined)
      await vi.advanceTimersByTimeAsync(0)
      await renaming
      expect(answers).toHaveLength(2)
      server.me = usual.me
      answers[1]?.(OFFLINE)
      answers[0]?.([200, US])
      await vi.advanceTimersByTimeAsync(5000)
      await restoring
      expect(account.signedIn).toBe(true)
    }))
  test('stops asking about one that was signed out meanwhile', () =>
    onClock(async () => {
      kept.set('orden:session', 'session')
      server.me = () => OFFLINE
      const restoring = account.restore()
      await vi.advanceTimersByTimeAsync(10_000)
      await restoring
      await account.signOut()
      const asked = askedMe()
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(askedMe()).toBe(asked)
    }))
  test.each<[number, unknown, string | null]>([
    [401, { error: 'sign in first' }, null],
    [401, '<html>blocked</html>', 'session'],
    [403, '<html>Attention Required! | Cloudflare</html>', 'session'],
    [403, { error: 'that is not something a token can do' }, 'session'],
  ])('signs out only when the account itself refuses the token (%i %j)', async (status, body, after) => {
    server.me = () => [status, body]
    await restored('session')
    expect(account).toMatchObject({ signedIn: false, token: after })
    expect(saved()).toBe(after)
  })
  test('is not ended by a refused sync before the account is asked, nor by spaces that cannot be listed', async () => {
    server.spaces = () => OFFLINE
    await restored('session')
    const asked = askedMe()
    const refused = Object.assign(new Error('blocked'), { status: 401 })
    expect(account.signedOutBy(new Error('offline'))).toBe(false)
    expect(account.signedOutBy(refused)).toBe(true)
    await vi.waitFor(() => expect(askedMe()).toBe(asked + 1))
    expect(account.signedIn).toBe(true)
    server.me = () => [401, { error: 'sign in first' }]
    account.signedOutBy(refused)
    await vi.waitFor(() => expect(saved()).toBeNull())
    expect(account.token).toBeNull()
  })
})
describe('a session whose account cannot be reached (lxorb/orden-issues#1722)', () => {
  test('is known by its name, says Offline where it would ask to sign in, and is asked once the network is back', async () => {
    await account.form.verify('123456')
    await launch()
    server.me = () => OFFLINE
    await restored('session')
    expect(account).toMatchObject({ user: null, unreached: true, known: US.user, name: 'me' })
    const { busy } = await import('../../ui-kit/src/api')
    account.form.ask()
    expect(account.form.open).toBe(false)
    expect(busy.trouble).toBe('Offline')
    server.me = () => [200, US]
    window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(account.signedIn).toBe(true))
    expect(account.unreached).toBe(false)
  })
  test('leaves no name behind once signed out, or when it turns out to be a guest', async () => {
    await offlineAs()
    await account.signOut()
    expect(account.name).toBeNull()
    expect(kept.has('orden:account-known')).toBe(false)
    await account.form.verify('123456')
    server.me = () => [200, GUEST]
    await account.recheck()
    expect(account).toMatchObject({ name: 'Windows wren', known: null, who: 'guest:g1' })
    expect(kept.get('orden:account-known')).not.toContain('me@example.com')
  })
  test('still has the settings it last said, and never those said to another', async () => {
    kept.set('orden:settings-heard', JSON.stringify({ who: 'u1', settings: { archivedSpaces: ['s1'] } }))
    await offlineAs()
    const { heardSettings } = await import('./account-owed')
    expect(heardSettings()).toEqual({ archivedSpaces: ['s1'] })
    kept.set('orden:settings-heard', JSON.stringify({ who: 'u2', settings: { archivedSpaces: ['s2'] } }))
    expect(heardSettings()).toBeUndefined()
  })
  test('is nobody while the record on the device is of another session', async () => {
    kept.set('orden:account-known', JSON.stringify({ token: 'earlier', who: 'u2', known: OTHER.user }))
    await offlineAs({})
    expect(account).toMatchObject({ unreached: true, known: null, who: null })
  })
  test('is the one its time records were kept for, in an app that keeps no todos', async () => {
    kept.set('orden:session-owner', 'u1')
    await offlineAs({})
    expect(account).toMatchObject({ unreached: true, accountId: 'u1' })
    await account.signOut()
    expect(kept.has('orden:session-owner')).toBe(false)
  })
  test('is the one its todos were kept for, at the first start of a version that keeps the account itself', async () => {
    kept.set('orden:todos-owner', 'u1')
    await offlineAs({})
    expect(account).toMatchObject({ unreached: true, accountId: 'u1' })
    server.me = () => [200, GUEST]
    await account.recheck()
    expect(account).toMatchObject({ who: 'guest:g1', accountId: null })
    expect(kept.has('orden:todos-owner')).toBe(false)
  })
})
test('a guest is signed in with no account behind it, so nothing it changes is owed to the next one', async () => {
  let told = 0
  account.holdsNoAccount(() => told++)
  server.me = () => [200, GUEST]
  await restored('guest-session')
  expect(account).toMatchObject({ signedIn: true, user: null, me: null, name: 'Windows wren', noAccountForSure: true })
  expect(told).toBe(1)
  account.holdsNoAccount(() => told++)
  expect(told).toBe(2)
  await account.arrive(account.question(), 'link-session', { guest: { id: 'g1', name: 'Windows wren' } })
  expect(account).toMatchObject({ settling: { on: false }, syncable: true })
})
test.each([
  ['here', () => account.signOut('deleted')],
  ['in another window, which this one has not heard of yet', () => kept.delete('orden:session')],
])('an answer to a sign-in asked before the account was left %s signs nobody in', async (_where, leave) => {
  await account.form.verify('123456')
  let answer: (said: Said) => void = () => undefined
  server.verify = () => new Promise((done) => (answer = done))
  const late = account.form.verify('123456')
  await vi.waitFor(() => expect(server.asked.filter((one) => one === '/v1/auth/verify')).toHaveLength(2))
  await leave()
  answer([200, { token: 'late', ...US }])
  expect(await late).toBe(false)
  expect([account.token === 'late', saved()]).toEqual([false, null])
  const session = createHash('sha256').update('late').digest('hex')
  await vi.waitFor(() => expect(kept.get('orden:sign-outs-owed')).toContain(session))
})
test('a window that hears late that its account was left takes nothing of the next one from the device', async () => {
  await account.form.verify('123456')
  const late = account
  await launch()
  await restored('session')
  await account.arrive(account.question(), 'next', OTHER)
  const values = () => [...kept].filter(([key]) => !/^orden-count:|^orden:left-behind$/.test(key)).sort()
  const next = values()
  expect(kept.get('orden:account-known')).toContain('other@example.com')
  await late.signOut('expired')
  expect(late.known).toBeNull()
  await vi.waitFor(() => expect(values()).toEqual(next))
  expect([null, 'u1']).toContain(JSON.parse(kept.get('orden:left-behind') ?? 'null'))
})
describe('what is here for one account', () => {
  test.each<[string, () => Promise<unknown>, typeof US | typeof GUEST, (string | null)[], string?]>([
    ['nobody', () => Promise.resolve(), US, []],
    ['the same account', () => account.arrive(account.question(), 'first', US), US, []],
    ['another account', () => account.arrive(account.question(), 'first', OTHER), US, ['u2']],
    ['the same account, never reached', () => offlineAs(), US, []],
    ['another account, never reached', () => offlineAs(OTHER), US, ['u2']],
    ['somebody unknown, never reached', () => offlineAs({}), US, [null]],
    ['a guest who then signs in', () => account.arrive(account.question(), 'first', GUEST), US, [], 'guest:g1'],
    ['an account a guest follows', () => account.arrive(account.question(), 'first', US), GUEST, ['u1']],
  ])(
    'is let go of before the next arrives, unless it is the same person: %s',
    async (_was, before, next, left, was) => {
      await before()
      const told = forgetting()
      await account.arrive(account.question(), 'next', next, { was })
      expect(told).toEqual(left)
      expect(saved()).toBe('next')
      expect(await account.signIn?.ask((token) => Promise.resolve(token))).toBe('next')
    },
  )
})
