import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sha256 } from '../src/sync-server/src/crypto'
import { presenceOf } from '../src/sync-server-engine/src/people/presence'
import { availabilityAfter, profileChanges, seenPresence, statusIn } from '../src/sync-server-engine/src/people/profile'
import { call, joined, mail, signIn, stored, type TestEnv, testEnv } from './harness'
import { connect, hangUp, hub, send } from './hub-fakes'
import { invited } from './sync2'

const OWNER = 'owner@example.com'
const MEMBER = 'member@example.com'
const OTHER = 'other@example.com'
const STRANGER = 'stranger@example.com'
interface PeopleReply {
  people: Record<string, unknown>[]
  profile: { avatar: unknown }
  presence: Record<string, string>
  user: { nicks: Record<string, string> }
  spaces: { id: string; people?: string[] }[]
  link: { url: string }
}
describe('a profile change', () => {
  test('keeps what it names and leaves out what it does not', () => {
    expect(profileChanges({ pronouns: ' she / her ', bio: null })).toEqual({
      changes: { bio: null },
    })
    expect(profileChanges({})).toEqual({ changes: {} })
  })
  test('keeps a bio on its lines and an empty one as none', () => {
    expect(profileChanges({ bio: 'Line one\nline two\u0007' })).toEqual({
      changes: { bio: 'Line one\nline two' },
    })
    expect(profileChanges({ bio: '   ' })).toEqual({ changes: { bio: null } })
  })
  test('says what is wrong with what it cannot keep', () => {
    expect(profileChanges({ bio: 'x'.repeat(191) })).toEqual({
      problem: 'use at most 190 characters',
    })
    expect(profileChanges({ bio: 3 })).toEqual({ problem: 'bio must be text' })
    expect(profileChanges({ pronouns: 3 })).toEqual({ changes: {} })
    expect(profileChanges({ accent: '#ff0000' })).toEqual({ changes: {} })
    expect(profileChanges({ zone: 'Mars/Olympus' })).toEqual({
      problem: 'zone must be a time zone',
    })
    expect(profileChanges({ hidden: 'yes' })).toEqual({ problem: 'hidden must be true or false' })
    expect(profileChanges({ status: 'busy' })).toEqual({ problem: 'status must be an object' })
  })
  test('takes a status as an emoji, a line and an end, and an old quiet beside it', () => {
    expect(profileChanges({ status: { emoji: '🌴', text: ' On  leave ', until: 5000, quiet: true } })).toEqual({
      changes: { status: { emoji: '🌴', text: 'On leave', until: 5000 }, quiet: true },
    })
    expect(profileChanges({ status: { emoji: '', text: '', until: null, quiet: true } })).toEqual({
      changes: { status: null, quiet: true },
    })
  })
  test('takes one of four availabilities and refuses anything else', () => {
    expect(profileChanges({ availability: 'dnd' })).toEqual({ changes: { availability: 'dnd' } })
    expect(profileChanges({ availability: 'busy' })).toEqual({
      problem: 'availability must be one of online, away, dnd, offline',
    })
  })
})
describe('an availability', () => {
  test('is what was chosen, or what an older app’s switches say', () => {
    expect(availabilityAfter('online', { availability: 'away' })).toBe('away')
    expect(availabilityAfter('away', { bio: 'x' })).toBe('away')
    expect(availabilityAfter('dnd', { hidden: true })).toBe('offline')
    expect(availabilityAfter('offline', { hidden: false })).toBe('online')
    expect(availabilityAfter('offline', { quiet: true })).toBe('offline')
    expect(availabilityAfter('away', { quiet: true })).toBe('dnd')
    expect(availabilityAfter('dnd', { quiet: false })).toBe('online')
    expect(availabilityAfter('away', { quiet: false, hidden: false })).toBe('away')
  })
  test('shows the others offline, away or what the devices say', () => {
    expect(seenPresence('offline', 'active')).toBe('offline')
    expect(seenPresence('away', 'active')).toBe('away')
    expect(seenPresence('away', null)).toBe('offline')
    expect(seenPresence('dnd', 'active')).toBe('active')
    expect(seenPresence('online', 'away')).toBe('away')
  })
})
describe('a status', () => {
  const kept = JSON.stringify({ emoji: '🍝', text: 'Lunch', until: 1000, quiet: false })
  test('stands until its time', () => {
    expect(statusIn(kept, 999)).toEqual({ emoji: '🍝', text: 'Lunch', until: 1000 })
  })
  test('is gone at its time, with nothing run to take it away', () => {
    expect(statusIn(kept, 1000)).toBeNull()
  })
  test('without an end stands for good', () => {
    const forever = JSON.stringify({ emoji: '🎧', text: 'Focus', until: null })
    expect(statusIn(forever, Number.MAX_SAFE_INTEGER)?.text).toBe('Focus')
  })
  test('that holds nothing is none', () => {
    expect(statusIn(JSON.stringify({ emoji: '', text: ' ', until: null }), 0)).toBeNull()
    expect(statusIn('not json', 0)).toBeNull()
  })
})
describe('presence, worked out', () => {
  test('is active with any device in use, away with one connected, offline with none', () => {
    expect(presenceOf([])).toBe('offline')
    expect(presenceOf([{ active: false, guest: false }])).toBe('away')
    expect(
      presenceOf([
        { active: false, guest: false },
        { active: true, guest: false },
      ]),
    ).toBe('active')
  })
})
describe('the routes', () => {
  let env: TestEnv
  let owner: string
  let member: string
  let other: string
  let stranger: string
  let space: string
  async function idOf(token: string): Promise<string> {
    return (await call(env, '/v1/me', { token })).json.user.id
  }
  const invite = (email: string) => joined(env, owner, space, email)
  async function seen(token: string, ids: string[]): Promise<Record<string, unknown>[]> {
    const { json } = await call<PeopleReply>(env, `/v2/people?ids=${ids.join(',')}`, { token })
    return json.people
  }
  async function upload(token: string, bytes: string, type = 'image/webp'): Promise<string> {
    const hash = await sha256(bytes)
    const put = await call(env, `/v1/blobs/${hash}`, {
      method: 'PUT',
      token,
      raw: bytes,
      headers: { 'content-type': type },
    })
    expect(put.status).toBeLessThan(300)
    return hash
  }
  beforeEach(async () => {
    env = testEnv()
    owner = await signIn(env, OWNER)
    stranger = await signIn(env, STRANGER)
    space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Plans' } })).json.space.id
    member = await invite(MEMBER)
    other = await invite(OTHER)
  })
  afterEach(() => env.close())
  test('a profile is written and read back with the account', async () => {
    const put = await call(env, '/v2/me/profile', {
      method: 'PUT',
      token: member,
      body: {
        bio: 'Thesis on sparse solvers.',
        accent: 'teal',
        zone: 'Europe/Zurich',
        status: { emoji: '🌴', text: 'Away', until: null },
      },
    })
    expect(put.status).toBe(200)
    const { json } = await call(env, '/v1/me', { token: member })
    expect(json.user).toMatchObject({
      bio: 'Thesis on sparse solvers.',
      zone: 'Europe/Zurich',
      status: { emoji: '🌴', text: 'Away', until: null, quiet: false },
      avatar: null,
      availability: 'online',
      hidden: false,
      nicks: {},
    })
    expect(json.user).not.toHaveProperty('accent')
  })
  test('has no pronouns: a change that still carries them is taken and they are kept nowhere', async () => {
    const put = await call(env, '/v2/me/profile', {
      method: 'PUT',
      token: member,
      body: { pronouns: 'they/them', bio: 'Still here.' },
    })
    expect(put.status).toBe(200)
    const { json } = await call(env, '/v1/me', { token: member })
    expect(json.user).toMatchObject({ bio: 'Still here.' })
    expect(json.user).not.toHaveProperty('pronouns')
    expect(env.db.prepare('select pronouns from users where email = ?').get(MEMBER)).toEqual({ pronouns: null })
    const id = (env.db.prepare('select id from users where email = ?').get(MEMBER) as { id: string }).id
    const listed = await call<PeopleReply>(env, `/v2/people?ids=${id}`, { token: other })
    expect(JSON.stringify(listed.json)).not.toContain('pronouns')
  })
  test('a profile change that is wrong is refused with its sentence', async () => {
    const put = await call(env, '/v2/me/profile', {
      method: 'PUT',
      token: member,
      body: { bio: 'x'.repeat(191) },
    })
    expect(put.status).toBe(400)
    expect(put.json.error).toBe('use at most 190 characters')
  })
  test('is read by the people who share something with them, and by nobody else', async () => {
    const ownerId = await idOf(owner)
    const memberId = await idOf(member)
    const otherId = await idOf(other)
    const strangerId = await idOf(stranger)
    const all = [ownerId, memberId, otherId, strangerId]
    const names = async (token: string) => (await seen(token, all)).map((one) => one.id).sort()
    expect(await names(owner)).toEqual([ownerId, memberId, otherId].sort())
    expect(await names(member)).toEqual([ownerId, memberId, otherId].sort())
    expect(await names(stranger)).toEqual([strangerId])
  })
  test('says a name, never an address', async () => {
    const memberId = await idOf(member)
    const [person] = await seen(owner, [memberId])
    expect(person).toMatchObject({ id: memberId, name: 'member', avatar: null })
    expect(JSON.stringify(person)).not.toContain('@')
  })
  test('an invitation not yet opened shows the face to its owner only', async () => {
    const late = await signIn(env, 'late@example.com')
    await mail(() =>
      call(env, `/v1/spaces/${space}/share/invite`, {
        token: owner,
        body: { email: 'late@example.com', role: 'read' },
      }),
    )
    const [ownerId, lateId] = await Promise.all([idOf(owner), idOf(late)])
    expect((await seen(owner, [lateId])).map((one) => one.id)).toEqual([lateId])
    expect(await seen(late, [ownerId])).toEqual([])
  })
  test('a face is two WebP pictures of the account, and the old one is given back', async () => {
    const small = await upload(member, 'small face')
    const large = await upload(member, 'large face')
    const put = await call<PeopleReply>(env, '/v2/me/avatar', {
      method: 'PUT',
      token: member,
      body: { s: small, l: large },
    })
    expect(put.json.profile.avatar).toEqual({ s: small, l: large })
    const [person] = await seen(owner, [await idOf(member)])
    expect(person?.avatar).toEqual({ s: small, l: large })
    const next = [await upload(member, 'small two'), await upload(member, 'large two')]
    await call(env, '/v2/me/avatar', {
      method: 'PUT',
      token: member,
      body: { s: next[0], l: next[1] },
    })
    const held = env.db
      .prepare('select hash from blobs where hash in (?, ?, ?, ?)')
      .all(small, large, ...next)
      .map((row) => (row as { hash: string }).hash)
    expect(held.sort()).toEqual([...next].sort())
    const gone = await call<PeopleReply>(env, '/v2/me/avatar', { method: 'DELETE', token: member })
    expect(gone.json.profile.avatar).toBeNull()
    expect(env.db.prepare('select count(*) as n from blobs').get()).toEqual({ n: 0 })
  })
  test('signing in again brings the account’s face with it, as reading the account does', async () => {
    const small = await upload(member, 'small face')
    const large = await upload(member, 'large face')
    await call(env, '/v2/me/avatar', { method: 'PUT', token: member, body: { s: small, l: large } })
    const logged = await mail(() => call(env, '/v1/auth/code', { body: { email: MEMBER } }))
    const code = /(\d{3}) (\d{3})/.exec(logged)
    const verified = await call<{ user: { avatar: unknown } }>(env, '/v1/auth/verify', {
      body: { email: MEMBER, code: `${code?.[1]}${code?.[2]}` },
    })
    expect(verified.json.user.avatar).toEqual({ s: small, l: large })
  })
  test('a face given back stays where the account’s own note shows it', async () => {
    const small = await upload(owner, 'small face')
    const large = await upload(owner, 'large face')
    await call(env, '/v2/me/avatar', { method: 'PUT', token: owner, body: { s: small, l: large } })
    await call(env, `/v1/spaces/${space}/notes`, {
      token: owner,
      body: { path: 'me.md', content: `![](https://orden.so/i/${small}.webp)` },
    })
    await call(env, '/v2/me/avatar', { method: 'DELETE', token: owner })
    expect(await stored(env, small)).toBe(200)
    expect(env.db.prepare('select count(*) as n from blobs where hash = ?').get(small)).toEqual({
      n: 1,
    })
  })
  test('a face given back that cannot be decided yet is asked about again', async () => {
    const small = await upload(owner, 'small undecided')
    const large = await upload(owner, 'large undecided')
    await call(env, '/v2/me/avatar', { method: 'PUT', token: owner, body: { s: small, l: large } })
    const old = (
      await call(env, `/v1/spaces/${space}/notes`, {
        token: owner,
        body: { path: 'old.md', content: 'words' },
      })
    ).json.note.id
    env.db.prepare('update notes set front_rev = 1 where id = ?').run(old)
    await call(env, '/v2/me/avatar', { method: 'DELETE', token: owner })
    const queued = env.db
      .prepare('select hash from unused_blobs order by hash')
      .all()
      .map((row) => (row as { hash: string }).hash)
    expect(queued).toEqual([small, large].sort())
  })
  test('a face that is not WebP or JPEG, or not this account’s, is refused', async () => {
    const png = await upload(member, 'png bytes', 'image/png')
    const webp = await upload(member, 'webp bytes')
    const theirs = await upload(other, 'their bytes')
    for (const body of [
      { s: png, l: webp },
      { s: webp, l: theirs },
    ]) {
      const put = await call(env, '/v2/me/avatar', { method: 'PUT', token: member, body })
      expect(put.status).toBe(400)
      expect(put.json.error).toBe('upload both pictures first')
    }
    const bad = await call(env, '/v2/me/avatar', {
      method: 'PUT',
      token: member,
      body: { s: 'nope', l: webp },
    })
    expect(bad.json.error).toBe('that is not a hash')
  })
  test('a nickname is the account’s own in one space, and empty takes it away', async () => {
    const memberId = await idOf(member)
    const set = await call(env, `/v2/spaces/${space}/nick`, {
      method: 'PUT',
      token: member,
      body: { nick: '  Lu  ' },
    })
    expect(set.json).toEqual({ nick: 'Lu' })
    expect((await call(env, `/v2/spaces/${space}/nicks`, { token: owner })).json).toEqual({
      nicks: { [memberId]: 'Lu' },
    })
    expect((await call<PeopleReply>(env, '/v1/me', { token: member })).json.user.nicks).toEqual({
      [space]: 'Lu',
    })
    await call(env, `/v2/spaces/${space}/nick`, {
      method: 'PUT',
      token: member,
      body: { nick: '' },
    })
    expect((await call(env, `/v2/spaces/${space}/nicks`, { token: owner })).json).toEqual({
      nicks: {},
    })
  })
  test('a nickname is nothing to somebody outside the space', async () => {
    const put = await call(env, `/v2/spaces/${space}/nick`, {
      method: 'PUT',
      token: stranger,
      body: { nick: 'Me' },
    })
    expect(put.status).toBe(404)
    expect((await call(env, `/v2/spaces/${space}/nicks`, { token: stranger })).status).toBe(404)
  })
  test('the switcher is told up to three faces of the others in a shared space', async () => {
    const ownerId = await idOf(owner)
    const memberId = await idOf(member)
    const otherId = await idOf(other)
    const peopleIn = async (token: string) =>
      (await call<PeopleReply>(env, '/v1/spaces', { token })).json.spaces.find((one) => one.id === space)?.people
    expect(await peopleIn(owner)).toEqual([memberId, otherId])
    expect(await peopleIn(member)).toEqual([ownerId, otherId])
  })
  test('presence says offline for somebody who appears offline, to everybody but them', async () => {
    const memberId = await idOf(member)
    env.db.prepare("insert into presence (user_id, state, at) values (?, 'active', 1)").run(memberId)
    const read = async (token: string) =>
      (await call<PeopleReply>(env, `/v2/presence?ids=${memberId}`, { token })).json.presence[memberId]
    expect(await read(owner)).toBe('active')
    await call(env, '/v2/me/profile', { method: 'PUT', token: member, body: { hidden: true } })
    expect(await read(owner)).toBe('offline')
    expect(await read(member)).toBe('active')
  })
  test('an availability is the account’s, told to its devices, and the others see what it allows', async () => {
    const memberId = await idOf(member)
    env.db.prepare("insert into presence (user_id, state, at) values (?, 'active', 1)").run(memberId)
    const told: string[] = []
    env.HUB = {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: (request: Request) => {
          told.push(request.headers.get('x-orden-hub') ?? '')
          return Promise.resolve(new Response(null, { status: 204 }))
        },
      }),
    } as unknown as DurableObjectNamespace
    const choose = (availability: string) =>
      call(env, '/v2/me/profile', { method: 'PUT', token: member, body: { availability } })
    const shown = async () => (await seen(owner, [memberId]))[0]
    await choose('away')
    expect(told).toEqual(['me'])
    expect((await call(env, '/v1/me', { token: member })).json.user).toMatchObject({ availability: 'away' })
    expect(await shown()).toMatchObject({ presence: 'away', status: null })
    await choose('dnd')
    expect(await shown()).toMatchObject({ presence: 'active', status: { quiet: true } })
    expect((await call(env, '/v1/me', { token: member })).json.user).toMatchObject({
      availability: 'dnd',
      hidden: false,
      status: { quiet: true },
    })
    await choose('offline')
    expect(await shown()).toMatchObject({ presence: 'offline', status: null })
    expect((await call(env, '/v1/me', { token: member })).json.user).toMatchObject({ hidden: true })
  })
  test('a change is told to every chat open in the spaces the person is in', async () => {
    const memberId = await idOf(member)
    const asked: { chat: string; ask: string | null; who: string | null }[] = []
    env.CHATS = {
      idFromName: (name: string) => name,
      get: (chat: string) => ({
        fetch: (request: Request) => {
          asked.push({
            chat,
            ask: request.headers.get('x-orden-chat-ask'),
            who: request.headers.get('x-orden-profile'),
          })
          return Promise.resolve(new Response(null, { status: 204 }))
        },
      }),
    } as unknown as DurableObjectNamespace
    env.db
      .prepare(
        `insert into chat_sockets (chat_id, space_id, who, opened_at)
         values ('c_open', ?, 'user:someone', 1), ('c_elsewhere', 'another-space', 'user:x', 1)`,
      )
      .run(space)
    await call(env, '/v2/me/profile', { method: 'PUT', token: member, body: { bio: 'he' } })
    expect(asked).toEqual([{ chat: 'c_open', ask: 'profile', who: `user:${memberId}` }])
  })
  test('a guest reaches none of it', async () => {
    const link = await call<PeopleReply>(env, `/v1/spaces/${space}/share/link`, {
      method: 'PUT',
      token: owner,
      body: { role: 'read', mode: 'open' },
    })
    const token = /\/join\/([a-f0-9]+)/.exec(link.json.link.url)?.[1] ?? ''
    const guest = (await call(env, `/v1/join/${token}`, { method: 'POST', body: {} })).json.token
    expect((await call(env, '/v2/people?ids=x', { token: guest })).status).toBe(403)
    expect((await call(env, '/v2/me/profile', { method: 'PUT', token: guest, body: {} })).status).toBe(403)
  })
})
describe('two people each given one note of a space', () => {
  test('are not shown to each other; somebody in the whole space is', async () => {
    const env = testEnv()
    const owner = await signIn(env, OWNER)
    const space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Shared' } })).json.space.id
    const note = async (name: string) =>
      (
        await call(env, `/v1/spaces/${space}/notes`, {
          token: owner,
          body: { path: name, content: 'words' },
        })
      ).json.note.id
    const [a, b] = [await note('a.md'), await note('b.md')]
    const holder = await invited(env, owner, space, 'holder-a@example.com', 'read', a)
    const sameNote = await invited(env, owner, space, 'holder-a2@example.com', 'read', a)
    const elsewhere = await invited(env, owner, space, 'holder-b@example.com', 'read', b)
    const whole = await invited(env, owner, space, MEMBER, 'read')
    const sees = async (token: string, about: string) => {
      const id = (await call(env, '/v1/me', { token: about })).json.user.id
      return (await call<PeopleReply>(env, `/v2/people?ids=${id}`, { token })).json.people.length
    }
    expect(await sees(holder, elsewhere)).toBe(0)
    expect(await sees(elsewhere, holder)).toBe(0)
    expect(await sees(holder, sameNote)).toBe(1)
    expect(await sees(holder, whole)).toBe(1)
    expect(await sees(whole, holder)).toBe(1)
    env.close()
  })
})
describe('presence, kept by the hub', () => {
  const USER = 'user-presence'
  const T0 = Date.UTC(2026, 9, 7, 9)
  let env: TestEnv
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    env = testEnv()
    env.db.prepare('insert into users (id, email, created_at) values (?, ?, 1)').run(USER, 'p@q.r')
  })
  afterEach(() => {
    vi.useRealTimers()
    env.close()
  })
  const row = () =>
    env.db.prepare('select state, at from presence where user_id = ?').get(USER) as
      { state: string; at: number } | undefined
  async function device(made: ReturnType<typeof hub>['hub'], id: string) {
    env.db
      .prepare(
        `insert into sessions (token_hash, user_id, created_at, expires_at, id)
         values (?, ?, 1, 9e15, ?)`,
      )
      .run(`hash-${id}`, USER, `session-${id}`)
    const socket = connect(made, { device: id, who: USER, session: `session-${id}` })
    await send(made, socket, { t: 'hello', device: id, name: id, platform: 'windows', app: '1' })
    return socket
  }
  test('is written when it changes, and only then', async () => {
    const { hub: made, state } = hub(env)
    const laptop = await device(made, 'device-laptop')
    expect(row()).toEqual({ state: 'active', at: T0 })
    vi.setSystemTime(T0 + 1000)
    const phone = await device(made, 'device-phone')
    expect(row()).toEqual({ state: 'active', at: T0 })
    vi.setSystemTime(T0 + 2000)
    await send(made, laptop, { t: 'idle' })
    expect(row()?.state).toBe('active')
    await send(made, phone, { t: 'idle' })
    expect(row()).toEqual({ state: 'away', at: T0 + 2000 })
    vi.setSystemTime(T0 + 3000)
    await hangUp(made, state, laptop)
    expect(row()?.state).toBe('away')
    await hangUp(made, state, phone)
    expect(row()).toEqual({ state: 'offline', at: T0 + 3000 })
  })
  test('is offline within three minutes of a device that goes quiet without hanging up', async () => {
    const { hub: made, state } = hub(env)
    const laptop = await device(made, 'device-laptop')
    const phone = await device(made, 'device-phone')
    await send(made, laptop, { t: 'idle' })
    expect(row()?.state).toBe('active')
    expect(state.alarm).not.toBeNull()
    laptop.beatAt = new Date(T0 + 140_000)
    vi.setSystemTime(state.alarm ?? 0)
    await made.alarm()
    expect(phone.closedWith?.code).toBe(4408)
    expect(laptop.closedWith).toBeNull()
    expect(row()?.state).toBe('away')
    expect(state.alarm).toBeGreaterThan(Date.now())
    vi.setSystemTime(state.alarm ?? 0)
    await made.alarm()
    expect(laptop.closedWith?.code).toBe(4408)
    expect(row()?.state).toBe('offline')
  })
  test('is offline after a restart of the hub that nobody came back to', async () => {
    const { hub: made, state } = hub(env)
    const laptop = await device(made, 'device-laptop')
    state.drop(laptop)
    vi.setSystemTime(state.alarm ?? 0)
    await made.alarm()
    expect(row()?.state).toBe('offline')
  })
  test('is offline while Orden is closed to the tray, and back when it is opened', async () => {
    const { hub: made } = hub(env)
    const laptop = await device(made, 'device-laptop')
    await send(made, laptop, { t: 'closed' })
    expect(row()?.state).toBe('offline')
    await send(made, laptop, { t: 'active' })
    expect(row()?.state).toBe('active')
  })
  test('never touches what the person chose', async () => {
    const { hub: made, state } = hub(env)
    for (const chosen of ['online', 'dnd', 'offline']) {
      env.db.prepare('update users set availability = ? where id = ?').run(chosen, USER)
      const laptop = await device(made, `device-${chosen}`)
      for (const t of ['idle', 'active', 'closed', 'active']) await send(made, laptop, { t })
      await hangUp(made, state, laptop)
      expect(env.db.prepare('select availability from users where id = ?').get(USER)).toEqual({ availability: chosen })
    }
  })
  test('is nothing a guest’s socket says', async () => {
    const { hub: made } = hub(env)
    connect(made, { device: 'g', who: 'guest-1', guest: true })
    await send(made, connect(made, { device: 'g2', who: 'guest-1', guest: true }), {
      t: 'hello',
      device: 'g2',
      name: 'Firefox',
      platform: 'web',
      app: '1',
    })
    expect(env.db.prepare('select count(*) as n from presence').get()).toEqual({ n: 0 })
  })
})
