import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sha256 } from '../src/sync-server/src/crypto'
import { availabilityAfter, profileChanges, seenPresence, statusIn } from '../src/sync-server-engine/src/people/profile'
import { call, joined, mail, signIn, stored, type TestEnv, testEnv, pastGuest } from './harness'
import { connect, hangUp, hub, send } from './hub-fakes'
import { invited } from './sync2'

const OWNER = 'owner@example.com'
const MEMBER = 'member@example.com'
interface PeopleReply {
  people: Record<string, unknown>[]
  profile: { avatar: unknown }
  presence: Record<string, string>
  user: { nicks: Record<string, string> }
  spaces: { id: string; people?: string[] }[]
}
test('a profile change keeps what it names, cleaned, and says what is wrong with what it cannot keep', () => {
  const leave = { emoji: '🌴', text: ' On  leave ', until: 5000, quiet: true }
  for (const [said, kept] of [
    [{}, {}],
    [{ pronouns: ' she / her ', accent: '#ff0000', bio: null }, { bio: null }],
    [{ bio: 'Line one\nline two\u0007' }, { bio: 'Line one\nline two' }],
    [{ bio: '   ' }, { bio: null }],
    [{ status: leave }, { status: { emoji: '🌴', text: 'On leave', until: 5000 }, quiet: true }],
    [{ status: { emoji: '', text: '', until: null, quiet: true } }, { status: null, quiet: true }],
    [{ availability: 'dnd' }, { availability: 'dnd' }],
  ]) {
    expect(profileChanges(said as Record<string, unknown>)).toEqual({ changes: kept })
  }
  for (const [said, problem] of [
    [{ bio: 'x'.repeat(191) }, 'use at most 190 characters'],
    [{ bio: 3 }, 'bio must be text'],
    [{ zone: 'Mars/Olympus' }, 'zone must be a time zone'],
    [{ hidden: 'yes' }, 'hidden must be true or false'],
    [{ status: 'busy' }, 'status must be an object'],
    [{ availability: 'busy' }, 'availability must be one of online, away, dnd, offline'],
  ] as const) {
    expect(profileChanges(said)).toEqual({ problem })
  }
})
test('an availability is what was chosen, or what an older app’s switches say', () => {
  expect(availabilityAfter('online', { availability: 'away' })).toBe('away')
  expect(availabilityAfter('away', { bio: 'x' })).toBe('away')
  expect(availabilityAfter('dnd', { hidden: true })).toBe('offline')
  expect(availabilityAfter('offline', { hidden: false })).toBe('online')
  expect(availabilityAfter('offline', { quiet: true })).toBe('offline')
  expect(availabilityAfter('away', { quiet: true })).toBe('dnd')
  expect(availabilityAfter('dnd', { quiet: false })).toBe('online')
  expect(availabilityAfter('away', { quiet: false, hidden: false })).toBe('away')
})
test('an availability shows the others offline, away or what the devices say', () => {
  expect(seenPresence('offline', 'active')).toBe('offline')
  expect(seenPresence('away', 'active')).toBe('away')
  expect(seenPresence('away', null)).toBe('offline')
  expect(seenPresence('dnd', 'active')).toBe('active')
  expect(seenPresence('online', 'away')).toBe('away')
})
test('a status stands until its time, for good without one, and is none when it holds nothing', () => {
  const kept = JSON.stringify({ emoji: '🍝', text: 'Lunch', until: 1000, quiet: false })
  expect(statusIn(kept, 999)).toEqual({ emoji: '🍝', text: 'Lunch', until: 1000 })
  expect(statusIn(kept, 1000)).toBeNull()
  const forever = JSON.stringify({ emoji: '🎧', text: 'Focus', until: null })
  expect(statusIn(forever, Number.MAX_SAFE_INTEGER)?.text).toBe('Focus')
  expect(statusIn(JSON.stringify({ emoji: '', text: ' ', until: null }), 0)).toBeNull()
  expect(statusIn('not json', 0)).toBeNull()
})
describe('the routes', () => {
  let env: TestEnv
  let owner: string
  let member: string
  let other: string
  let stranger: string
  let space: string
  const idOf = async (token: string) => (await call(env, '/v1/me', { token })).json.user.id
  const seen = async (token: string, ids: string[]) =>
    (await call<PeopleReply>(env, `/v2/people?ids=${ids.join(',')}`, { token })).json.people
  const write = (token: string, body: Record<string, unknown>) =>
    call(env, '/v2/me/profile', { method: 'PUT', token, body })
  const wear = (token: string, s: string | undefined, l: string | undefined) =>
    call<PeopleReply & { error?: string }>(env, '/v2/me/avatar', { method: 'PUT', token, body: { s, l } })
  const bare = (token: string) => call<PeopleReply>(env, '/v2/me/avatar', { method: 'DELETE', token })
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
  async function face(token: string, name = 'face'): Promise<{ s: string; l: string }> {
    const both = { s: await upload(token, `small ${name}`), l: await upload(token, `large ${name}`) }
    expect((await wear(token, both.s, both.l)).json.profile.avatar).toEqual(both)
    return both
  }
  const hashes = (table: string) =>
    (env.db.prepare(`select hash from ${table}`).all() as { hash: string }[]).map((one) => one.hash).sort()
  beforeEach(async () => {
    env = testEnv()
    owner = await signIn(env, OWNER)
    stranger = await signIn(env, 'stranger@example.com')
    space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Plans' } })).json.space.id
    member = await joined(env, owner, space, MEMBER)
    other = await joined(env, owner, space, 'other@example.com')
  })
  afterEach(() => env.close())
  test('a profile is written and read back with the account, and pronouns are kept nowhere', async () => {
    const changed = await write(member, {
      bio: 'Thesis on sparse solvers.',
      pronouns: 'they/them',
      zone: 'Europe/Zurich',
      status: { emoji: '🌴', text: 'Away', until: null },
    })
    expect(changed.status).toBe(200)
    const { user } = (await call(env, '/v1/me', { token: member })).json
    expect(user).toMatchObject({
      bio: 'Thesis on sparse solvers.',
      zone: 'Europe/Zurich',
      status: { emoji: '🌴', text: 'Away', until: null, quiet: false },
      avatar: null,
      availability: 'online',
      hidden: false,
      nicks: {},
    })
    expect(user).not.toHaveProperty('pronouns')
    expect(env.db.prepare('select pronouns from users where email = ?').get(MEMBER)).toEqual({ pronouns: null })
    const refused = await write(member, { bio: 'x'.repeat(191) })
    expect(refused.status).toBe(400)
    expect(refused.json.error).toBe('use at most 190 characters')
  })
  test('is read by the people who share something with them, by nobody else, and never says an address', async () => {
    const [ownerId, memberId, otherId, strangerId] = await Promise.all([owner, member, other, stranger].map(idOf))
    const all = [ownerId, memberId, otherId, strangerId] as string[]
    const ids = async (token: string) => (await seen(token, all)).map((one) => one.id).sort()
    expect(await ids(owner)).toEqual([ownerId, memberId, otherId].sort())
    expect(await ids(member)).toEqual([ownerId, memberId, otherId].sort())
    expect(await ids(stranger)).toEqual([strangerId])
    const [person] = await seen(owner, [memberId ?? ''])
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
    const [ownerId, lateId] = [await idOf(owner), await idOf(late)]
    expect((await seen(owner, [lateId])).map((one) => one.id)).toEqual([lateId])
    expect(await seen(late, [ownerId])).toEqual([])
  })
  test('people each given one note of a space are not shown to each other; somebody in the whole space is', async () => {
    const note = async (path: string) =>
      (await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path, content: 'words' } })).json.note.id
    const [a, b] = [await note('a.md'), await note('b.md')]
    const holder = await invited(env, owner, space, 'holder-a@example.com', 'read', a)
    const sameNote = await invited(env, owner, space, 'holder-a2@example.com', 'read', a)
    const elsewhere = await invited(env, owner, space, 'holder-b@example.com', 'read', b)
    const sees = async (token: string, about: string) => (await seen(token, [await idOf(about)])).length === 1
    expect(await sees(holder, elsewhere)).toBe(false)
    expect(await sees(elsewhere, holder)).toBe(false)
    expect(await sees(holder, sameNote)).toBe(true)
    expect(await sees(holder, member)).toBe(true)
    expect(await sees(member, holder)).toBe(true)
  })
  test('a face is two WebP pictures of the account, there on the next sign-in, and the old one is given back', async () => {
    const first = await face(member)
    const [person] = await seen(owner, [await idOf(member)])
    expect(person?.avatar).toEqual(first)
    const code = /(\d{3}) (\d{3})/.exec(await mail(() => call(env, '/v1/auth/code', { body: { email: MEMBER } })))
    const verified = await call<{ user: { avatar: unknown } }>(env, '/v1/auth/verify', {
      body: { email: MEMBER, code: `${code?.[1]}${code?.[2]}` },
    })
    expect(verified.json.user.avatar).toEqual(first)
    const next = await face(member, 'two')
    expect(hashes('blobs')).toEqual([next.s, next.l].sort())
    expect((await bare(member)).json.profile.avatar).toBeNull()
    expect(hashes('blobs')).toEqual([])
  })
  test('a face given back stays where the account’s own note shows it', async () => {
    const { s } = await face(owner)
    await call(env, `/v1/spaces/${space}/notes`, {
      token: owner,
      body: { path: 'me.md', content: `![](https://orden.so/i/${s}.webp)` },
    })
    await bare(owner)
    expect(await stored(env, s)).toBe(200)
    expect(hashes('blobs')).toEqual([s])
  })
  test('a face given back that cannot be decided yet is asked about again', async () => {
    const { s, l } = await face(owner)
    await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path: 'old.md', content: 'words' } })
    env.db.prepare("update notes set front_rev = 1 where path = 'old.md'").run()
    await bare(owner)
    expect(hashes('unused_blobs')).toEqual([s, l].sort())
  })
  test('two changes of one face at once give back every face but the last', async () => {
    await face(member)
    const [two, three] = [await upload(member, 'face two'), await upload(member, 'face three')]
    let second: ReturnType<typeof wear> | undefined
    env.justBefore(/update users set avatar/, () => {
      second = wear(member, two, two)
    })
    await wear(member, three, three)
    await second
    const [me] = await seen(member, [await idOf(member)])
    const [left, ...others] = hashes('blobs')
    expect(others).toEqual([])
    expect(me?.avatar).toEqual({ s: left, l: left })
  })
  test('a face being put on and its picture being given back never leave the one without the other', async () => {
    const picture = await upload(member, 'face')
    env.justBefore(/delete from blobs/, () => {
      const face = JSON.stringify({ s: picture, l: picture })
      env.db.prepare('update users set avatar = ? where email = ?').run(face, MEMBER)
    })
    await call(env, `/v1/blobs/${picture}`, { method: 'DELETE', token: member })
    expect(hashes('blobs')).toEqual([picture])
    expect(await stored(env, picture)).toBe(200)
    env.justBefore(/update users set avatar/, () => env.db.exec('update users set avatar = null; delete from blobs'))
    expect((await wear(member, picture, picture)).status).toBe(400)
    expect(await seen(member, [await idOf(member)])).toMatchObject([{ avatar: null }])
  })
  test('an older app’s switch changes the availability of that moment', async () => {
    env.justBefore(/availability = coalesce/, () => {
      env.db.prepare("update users set availability = 'offline' where email = ?").run(MEMBER)
    })
    await write(member, { status: { emoji: '', text: '', until: null, quiet: true } })
    expect((await call(env, '/v1/me', { token: member })).json.user).toMatchObject({ availability: 'offline' })
  })
  test('a face that is not WebP or JPEG, or not this account’s, is refused', async () => {
    const webp = await upload(member, 'webp bytes')
    const png = await upload(member, 'png bytes', 'image/png')
    const theirs = await upload(other, 'their bytes')
    expect((await wear(member, png, webp)).json.error).toBe('upload both pictures first')
    expect((await wear(member, webp, theirs)).json.error).toBe('upload both pictures first')
    expect((await wear(member, 'nope', webp)).json.error).toBe('that is not a hash')
  })
  test('a nickname is the account’s own in one space, empty takes it away, and nobody outside reaches it', async () => {
    const memberId = await idOf(member)
    const name = (token: string, nick: string) =>
      call(env, `/v2/spaces/${space}/nick`, { method: 'PUT', token, body: { nick } })
    const nicks = (token: string) => call(env, `/v2/spaces/${space}/nicks`, { token })
    expect((await name(member, '  Lu  ')).json).toEqual({ nick: 'Lu' })
    expect((await nicks(owner)).json).toEqual({ nicks: { [memberId]: 'Lu' } })
    expect((await call<PeopleReply>(env, '/v1/me', { token: member })).json.user.nicks).toEqual({ [space]: 'Lu' })
    await name(member, '')
    expect((await nicks(owner)).json).toEqual({ nicks: {} })
    expect((await name(stranger, 'Me')).status).toBe(404)
    expect((await nicks(stranger)).status).toBe(404)
  })
  test('the switcher is told up to three faces of the others in a shared space', async () => {
    const [ownerId, memberId, otherId] = await Promise.all([owner, member, other].map(idOf))
    const peopleIn = async (token: string) =>
      (await call<PeopleReply>(env, '/v1/spaces', { token })).json.spaces.find((one) => one.id === space)?.people
    expect(await peopleIn(owner)).toEqual([memberId, otherId])
    expect(await peopleIn(member)).toEqual([ownerId, otherId])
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
    const shown = async () => (await seen(owner, [memberId]))[0]
    const mine = async () => (await call(env, '/v1/me', { token: member })).json.user
    const present = async (token: string) =>
      (await call<PeopleReply>(env, `/v2/presence?ids=${memberId}`, { token })).json.presence[memberId]
    await write(member, { availability: 'away' })
    expect(told).toEqual(['me'])
    await call(env, `/v2/spaces/${space}/nick`, { method: 'PUT', token: member, body: { nick: 'Lu' } })
    expect(told).toEqual(['me', 'me'])
    await call(env, '/v1/me', { method: 'PATCH', token: member, body: { name: 'Lucy' } })
    expect(told).toEqual(['me', 'me', 'me'])
    expect(await mine()).toMatchObject({ availability: 'away' })
    expect(await shown()).toMatchObject({ presence: 'away', status: null })
    await write(member, { availability: 'dnd' })
    expect(await shown()).toMatchObject({ presence: 'active', status: { quiet: true } })
    expect(await mine()).toMatchObject({ availability: 'dnd', hidden: false, status: { quiet: true } })
    await write(member, { availability: 'offline' })
    expect(await shown()).toMatchObject({ presence: 'offline', status: null })
    expect(await mine()).toMatchObject({ hidden: true })
    expect(await present(owner)).toBe('offline')
    expect(await present(member)).toBe('active')
  })
  test('a change is told to every chat open in the spaces the person is in', async () => {
    const asked: { chat: string; ask: string | null; who: string | null }[] = []
    env.CHATS = {
      idFromName: (name: string) => name,
      get: (chat: string) => ({
        fetch: ({ headers }: Request) => {
          asked.push({ chat, ask: headers.get('x-orden-chat-ask'), who: headers.get('x-orden-profile') })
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
    await write(member, { bio: 'he' })
    expect(asked).toEqual([{ chat: 'c_open', ask: 'profile', who: `user:${await idOf(member)}` }])
  })
  test('a guest reaches none of it', async () => {
    const guest = (await pastGuest(env, space)).token
    expect((await call(env, '/v2/people?ids=x', { token: guest })).status).toBe(403)
    expect((await write(guest, {})).status).toBe(403)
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
    const socket = connect(made, { device: id, who: USER, session: `hash-${id}` })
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
  test('is what the devices said last, however two changes overlap', async () => {
    const { hub: made } = hub(env)
    const laptop = await device(made, 'device-laptop')
    await send(made, laptop, { t: 'idle' })
    let second: Promise<unknown> | undefined
    env.justBefore(/insert into presence/, () => {
      second = send(made, laptop, { t: 'closed' })
    })
    await send(made, laptop, { t: 'active' })
    await second
    expect(row()?.state).toBe('offline')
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
  test('is offline while Orden is closed to the tray, back when it is opened, and never touches what was chosen', async () => {
    const { hub: made } = hub(env)
    env.db.prepare("update users set availability = 'dnd' where id = ?").run(USER)
    const laptop = await device(made, 'device-laptop')
    await send(made, laptop, { t: 'closed' })
    expect(row()?.state).toBe('offline')
    await send(made, laptop, { t: 'active' })
    expect(row()?.state).toBe('active')
    expect(env.db.prepare('select availability from users where id = ?').get(USER)).toEqual({ availability: 'dnd' })
  })
  test('is nothing a guest’s socket says', async () => {
    const { hub: made } = hub(env)
    const guest = connect(made, { device: 'g2', who: 'guest-1', guest: true })
    await send(made, guest, { t: 'hello', device: 'g2', name: 'Firefox', platform: 'web', app: '1' })
    expect(env.db.prepare('select count(*) as n from presence').get()).toEqual({ n: 0 })
  })
})
