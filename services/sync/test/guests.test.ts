import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import {
  call,
  invitation,
  joined,
  mail,
  PAST_GUEST_SINCE,
  type Reply,
  signIn,
  testEnv,
  type JoinView,
  type ShareView,
  type TestEnv,
  pastGuest,
} from './harness'

type Given = 'write' | 'read'
const OWNER = 'owner@example.com'
const GUEST = 'guest@example.com'
const STRANGER = 'nobody@example.com'
const SHARED = 'Plans'
const SIGN_IN = { error: 'sign in to join this space', signIn: true }
let env: TestEnv
let owner: string
let space: string
let note: string
function ask<T = Reply>(token: string | null, method: string, path: string, body?: object) {
  return call<T>(env, path.startsWith('/v') ? path : `/v1/spaces/${space}${path}`, {
    method,
    ...(token && { token }),
    ...(body && { body }),
  })
}
const makeSpace = async (name: string, as = owner): Promise<string> =>
  (await ask(as, 'POST', '/v1/spaces', { name })).json.space.id
const makeNote = async (path: string, content: string): Promise<string> =>
  (await ask(owner, 'POST', '/notes', { path, content })).json.note.id
beforeEach(async () => {
  env = testEnv()
  owner = await signIn(env, OWNER)
  await ask(owner, 'PATCH', '/v1/me', { name: 'Emil' })
  space = await makeSpace(SHARED)
  note = await makeNote('plan.md', '# Plan\n')
})
afterEach(() => env.close())
async function shareLink(role: Given, mode: 'open' | 'approval', item = note): Promise<string> {
  const { json } = await ask<ShareView>(owner, 'PUT', `/share/link${item && `?item=${item}`}`, { role, mode })
  const found = /\/join\/([a-f0-9]+)/.exec(json.link?.url ?? '')
  if (!found?.[1]) throw new Error('no link was made')
  return found[1]
}
const revokeLink = () => ask(owner, 'DELETE', `/share/link?item=${note}`)
const inviteLink = (email: string, role: Given) => invitation(env, owner, space, email, role)
const follow = (link: string, token: string | null = null, body?: object) =>
  ask(token, 'POST', `/v1/join/${link}`, body)
const walked = async (role: Given, body?: object) => (await follow(await shareLink(role, 'open'), null, body)).json
const shareView = async () => (await ask<ShareView>(owner, 'GET', '/share')).json
const noteView = async () => (await ask<ShareView>(owner, 'GET', `/share?item=${note}`)).json
const waitingId = async () => (await noteView()).requests[0]?.guest ?? ''
const answer = (guest: string, method: string, body?: object) =>
  ask(owner, method, `/share/guests/${guest}?item=${note}`, body)
const letIn = (guest: string) => ask(owner, 'POST', `/share/guests/${guest}`)
const acceptAccount = () => ask(owner, 'POST', `/share/requests/${STRANGER}?item=${note}`)
const shared = async (as: string) =>
  (await ask<{ shared: { id: string; role: string }[] }>(as, 'GET', '/v1/shared')).json.shared
const railOf = async (as: string) => (await ask(as, 'GET', '/v1/spaces')).json.spaces
const namesOf = async (as: string) => (await railOf(as)).map((one) => one.name)
const me = (as: string) => ask(as, 'GET', '/v1/me')
const read = (as: string, id = note) => ask(as, 'GET', `/v1/notes/${id}`)
const write = (as: string, content = 'from a guest') => ask(as, 'PUT', `/v1/notes/${note}`, { content })
const guests = () => env.db.prepare('select id from guests').all().length
const guestRow = (guest: string, item: string, role: Given) =>
  env.db
    .prepare(
      'insert into guest_members (space_id, guest_id, item, role, joined_at, created_at) values (?, ?, ?, ?, 1, ?)',
    )
    .run(space, guest, item, role, PAST_GUEST_SINCE)
async function walkedIn(link: string, email: string, guest?: string) {
  let asked: Reply | undefined
  const sent = await mail(async () => {
    asked = (await follow(link, guest)).json
  })
  const code = /(\d{3}) (\d{3})/.exec(sent)
  if (!code) throw new Error(`no code was sent:\n${sent}`)
  const typed = { email, code: `${code[1]}${code[2]}`, ...(guest && { guest }) }
  const token: string = (await ask(null, 'POST', '/v1/auth/verify', typed)).json.token
  return { asked, token, joined: await follow(link, token) }
}
describe('the link in an invitation', () => {
  test('mails a code to the address it was sent to, and signs nobody in', async () => {
    const link = await inviteLink(GUEST, 'write')
    const sent = await mail(async () => {
      const { status, json } = await follow(link)
      expect(status).toBe(200)
      expect(json).toEqual({ code: true, email: GUEST, resendIn: expect.any(Number) })
    })
    expect(sent).toContain(GUEST)
    expect(sent).toMatch(/\d{3} \d{3}/)
    expect((await shareView()).members[0]?.pending).toBe(true)
  })
  test('opens the space once the mailed code is typed, once, and the code stays the way in', async () => {
    const link = await inviteLink(GUEST, 'write')
    const { joined, token } = await walkedIn(link, GUEST)
    expect([joined.status, joined.json.space.name, joined.json.space.role]).toEqual([200, SHARED, 'write'])
    expect((await railOf(token)).map((one) => [one.name, one.role])).toEqual([
      ['Notes', 'owner'],
      [SHARED, 'write'],
    ])
    expect((await shareView()).members[0]?.pending).toBe(false)
    expect((await follow(link)).status).toBe(404)
    const spent = await ask<JoinView>(null, 'GET', `/v1/join/${link}`)
    expect([spent.status, spent.json.error]).toEqual([404, 'that link has expired'])
    expect(await namesOf(await signIn(env, GUEST))).toEqual(['Notes', SHARED])
  })
  test('opens the account that address already had', async () => {
    const mine = await makeSpace('Mine', await signIn(env, GUEST))
    const { token } = await walkedIn(await inviteLink(GUEST, 'read'), GUEST)
    expect((await railOf(token)).map((one) => one.id)).toContain(mine)
  })
  test('opens nothing once it has run out', async () => {
    const link = await inviteLink(GUEST, 'write')
    env.db.exec('update space_members set expires_at = 1')
    expect((await follow(link)).status).toBe(404)
  })
  test('refuses an account signed in as somebody else', async () => {
    const { status, json } = await follow(await inviteLink(GUEST, 'read'), await signIn(env, STRANGER))
    expect([status, json.error]).toEqual([403, 'that invitation was sent to another address'])
  })
  test('changes nothing on a GET, which is what a mail client follows', async () => {
    const link = await inviteLink(GUEST, 'read')
    await ask(null, 'GET', `/v1/join/${link}`)
    expect((await shareView()).members[0]?.pending).toBe(true)
    expect((await follow(link)).status).toBe(200)
  })
})
describe('a link anybody may follow', () => {
  test('hands out a guest at once, named after the device or not, who reads and writes the note', async () => {
    const phone = await walked('write', { device: 'iPhone' })
    expect(phone.item).toMatchObject({ id: note, role: 'write' })
    expect(phone.guest.name).toMatch(/^iPhone \w+$/)
    expect((await read(phone.token)).json.content).toBe('# Plan\n')
    expect((await write(phone.token)).status).toBe(200)
    expect((await walked('read')).guest.name).toMatch(/^Guest \w+$/)
  })
  test('names that guest as whoever made the change, in versions and in activity, old rows too', async () => {
    const { token, guest } = await walked('write')
    env.db.exec('update note_versions set at = at - 600000')
    await write(token)
    env.db
      .prepare("insert into note_versions (note_id, at, hash, size, by, device) values (?, 1, 'old', 1, 'iPad', ?)")
      .run(note, `guest:${guest.id}`)
    const { versions } = (await ask<{ versions: { by: string }[] }>(owner, 'GET', `/v1/notes/${note}/versions`)).json
    expect(versions.map((one) => one.by)).toEqual([guest.name, 'Emil', guest.name])
    const { events } = (
      await ask<{ events: { kind: string; by: object | null }[] }>(owner, 'GET', `/v1/notes/${note}/activity`)
    ).json
    const by = { id: guest.id, name: guest.name }
    expect(events.find((one) => one.kind === 'edited')?.by).toMatchObject(by)
    expect(events.at(-1)?.by).toMatchObject(by)
  })
  test('refuses the keystroke when the link says read', async () => {
    const { token } = await walked('read')
    expect((await read(token)).status).toBe(200)
    const { status, json } = await write(token)
    expect([status, json.error]).toEqual([403, 'you can only read this space'])
  })
  test('lists the one note and no space', async () => {
    const { token } = await walked('read')
    expect(await railOf(token)).toEqual([])
    expect((await shared(token)).map((one) => [one.id, one.role])).toEqual([[note, 'read']])
  })
  test('keeps the guest across requests, who says who they are and may take a name, not an empty one', async () => {
    const { token, guest } = await walked('read', { device: 'Android' })
    const { json } = await me(token)
    expect(json.guest).toEqual({ id: guest.id, name: guest.name })
    expect(json.user).toBeUndefined()
    const named = async (name: string) => (await ask(token, 'PATCH', '/v1/me', { name })).json.guest.name
    expect(await named('   ')).toBe(guest.name)
    expect(await named('  Ada   Lovelace ')).toBe('Ada Lovelace')
    expect((await me(token)).json.guest.name).toBe('Ada Lovelace')
  })
  test('shows the guest to the owner', async () => {
    const { guest } = await walked('write', { device: 'Windows' })
    expect((await noteView()).members).toEqual([
      {
        id: null,
        avatar: null,
        email: null,
        guest: guest.id,
        name: guest.name,
        role: 'write',
        pending: false,
        since: expect.any(Number) as number,
        lastSeen: null,
        place: null,
      },
    ])
  })
  test('takes one guest per link followed, not one per request, twice at once too', async () => {
    const link = await shareLink('read', 'open')
    const { token, guest } = (await follow(link)).json
    const again = (await follow(link, token)).json
    expect([again.guest.id, again.item.id]).toEqual([guest.id, note])
    env.db.prepare('delete from guest_members where guest_id = ?').run(guest.id)
    env.justBefore(/insert into guest_members/, () => guestRow(guest.id, note, 'read'))
    expect((await follow(link, token)).status).not.toBe(500)
    expect((await noteView()).members).toHaveLength(1)
  })
  test('opens nothing once it is revoked, and leaves in who it let in', async () => {
    const link = await shareLink('read', 'open')
    const { token } = (await follow(link)).json
    await revokeLink()
    expect((await follow(link)).status).toBe(404)
    expect((await read(token)).status).toBe(200)
  })
  test('stops taking guests when it has taken a crowd in a minute', async () => {
    const link = await shareLink('read', 'open')
    const answers: number[] = []
    for (let attempt = 0; attempt < 22; attempt++) answers.push((await follow(link)).status)
    expect(answers).toContain(429)
  })
})
describe('a link that asks first', () => {
  test('says it will ask, and will not take somebody who says nothing about themselves', async () => {
    const link = await shareLink('read', 'approval')
    const told = { kind: 'link', space: SHARED, note: 'plan', asks: true, from: 'Emil' }
    expect((await ask<JoinView>(null, 'GET', `/v1/join/${link}`)).json).toMatchObject(told)
    const { status, json } = await follow(link, null, { device: 'Windows' })
    expect([status, json.error]).toEqual([400, 'say who you are'])
  })
  test('takes a name, and leaves them waiting', async () => {
    const { json } = await follow(await shareLink('write', 'approval'), null, { name: 'Ada' })
    expect(json.waiting).toBe(true)
    expect(json.item).toBeUndefined()
    expect(json.token).toBeTruthy()
    expect((await read(json.token)).status).toBe(404)
    expect(await shared(json.token)).toEqual([])
  })
  test('shows the owner who is waiting, and what they said', async () => {
    const link = await shareLink('write', 'approval')
    const sent = await mail(() => follow(link, null, { email: 'Ada@Example.com' }))
    expect(sent).toContain(OWNER)
    expect(sent).toContain('would like to join plan')
    const { requests, members } = await noteView()
    const who = { email: 'ada@example.com', name: 'ada@example.com', role: 'write', guest: expect.any(String) }
    expect(requests).toEqual([expect.objectContaining(who)])
    expect(members).toEqual([])
  })
  test('turns into the note when the owner accepts, at the role it promised', async () => {
    const link = await shareLink('write', 'approval')
    const { token } = (await follow(link, null, { name: 'Ada' })).json
    await shareLink('read', 'approval')
    await answer(await waitingId(), 'POST')
    expect((await follow(link, token)).json.item).toMatchObject({ id: note, role: 'write' })
    expect((await write(token)).status).toBe(200)
  })
  test('says so when the owner declines', async () => {
    const link = await shareLink('read', 'approval')
    const { token } = (await follow(link, null, { name: 'Ada' })).json
    await answer(await waitingId(), 'DELETE')
    const again = (await follow(link, token)).json
    expect([again.declined, again.item]).toEqual([true, undefined])
    expect(await noteView()).toMatchObject({ requests: [], members: [] })
  })
  test('lets an account wait by its address', async () => {
    const { json } = await follow(await shareLink('read', 'approval'), await signIn(env, STRANGER))
    expect(json.waiting).toBe(true)
    expect((await noteView()).requests[0]?.email).toBe(STRANGER)
  })
})
describe('a wait the reader ends', () => {
  let link: string
  let stranger: string
  const withdraw = (token: string | null) => ask(token, 'DELETE', `/v1/join/${link}`)
  const guestAsks = async (name = 'Ada'): Promise<string> => (await follow(link, null, { name })).json.token
  beforeEach(async () => {
    link = await shareLink('write', 'approval')
    stranger = await signIn(env, STRANGER)
  })
  test("takes a guest off the owner's list, and Accept finds nobody", async () => {
    const token = await guestAsks()
    const guest = await waitingId()
    expect((await withdraw(token)).status).toBe(200)
    expect((await noteView()).requests).toEqual([])
    expect((await answer(guest, 'POST')).status).toBe(404)
    expect((await follow(link, token, { again: true })).json.item).toBeUndefined()
  })
  test("takes an account off the owner's list, and Accept finds nobody", async () => {
    await follow(link, stranger)
    expect((await withdraw(stranger)).status).toBe(200)
    expect((await noteView()).requests).toEqual([])
    expect((await acceptAccount()).status).toBe(404)
    expect((await railOf(stranger)).map((one) => one.id)).not.toContain(space)
  })
  test('ends with the link: turning it off leaves nobody waiting to be let in', async () => {
    await guestAsks()
    await follow(link, stranger)
    expect((await noteView()).requests).toHaveLength(2)
    await revokeLink()
    expect((await noteView()).requests).toEqual([])
    expect((await acceptAccount()).status).toBe(404)
  })
  test('leaves no guest behind that the request was all of', async () => {
    const asked = await guestAsks()
    const other = await guestAsks('Bo')
    await withdraw(asked)
    await revokeLink()
    expect(guests()).toBe(0)
    expect((await me(other)).status).toBe(401)
  })
  test("is nobody's to end without a session", async () => {
    expect((await withdraw(null)).status).toBe(401)
  })
  test.each([
    ['a guest', 'guest_members', () => guestAsks()],
    ['an account', 'space_requests', () => follow(link, stranger).then(() => stranger)],
  ])('%s asking again after the request ran out is not put back', async (_, table, asks) => {
    const token = await asks()
    env.db.prepare(`delete from ${table} where space_id = ?`).run(space)
    expect((await follow(link, token, { again: true })).status).toBe(410)
    expect((await noteView()).requests).toEqual([])
  })
})
test.each(['open', 'approval'] as const)(
  'a link followed as a guest and then as an account leaves the owner one person, %s (lxorb/orden-issues#2768)',
  async (mode) => {
    const link = await shareLink('write', mode)
    const guest = (await follow(link, null, { name: 'Ada' })).json.token
    const { status } = await follow(link, await signIn(env, STRANGER), { guest })
    expect(status).toBe(200)
    const { members, requests } = await noteView()
    expect([...members, ...requests].map((one) => one.email)).toEqual([STRANGER])
  },
)
test.each([
  ['read', 'write', true],
  ['write', 'write', false],
  ['read', 'read', false],
] as const)(
  'a seat to %s the whole space leaves a request to %s a note standing only if it gives less, whichever came first',
  async (whole, asks, waits) => {
    const stranger = await signIn(env, STRANGER)
    const waiting = () => env.db.prepare('select role from space_requests').all().length > 0
    await follow(await shareLink(asks, 'approval'), stranger)
    await follow(await shareLink(whole, 'open', ''), stranger)
    expect(waiting()).toBe(waits)
    env.db.prepare('delete from space_requests').run()
    const link = await shareLink(asks, 'approval')
    const guest = (await follow(link, null, { name: 'Ada' })).json.token
    await signIn(env, STRANGER, guest)
    expect(waiting()).toBe(waits)
    env.db.prepare('delete from space_requests').run()
    const { json } = await follow(link, stranger)
    expect(json).toMatchObject(waits ? { waiting: true } : { item: { role: whole } })
    expect(waiting()).toBe(waits)
  },
)
test('a seat on a shared folder answers a request for a note in it', async () => {
  const stranger = await signIn(env, STRANGER)
  const head = await makeNote('Team/Team.md', '# Team\n')
  const inside = await makeNote('Team/plan.md', '# Plan\n')
  await follow(await shareLink('read', 'approval', inside), stranger)
  await follow(await shareLink('read', 'open', head), stranger)
  expect(env.db.prepare('select 1 from space_requests').all()).toEqual([])
  expect((await follow(await shareLink('read', 'approval', inside), stranger)).json.item.id).toBe(inside)
})
describe('somebody who may read the whole space and write one note', () => {
  let stranger: string
  const right = (role: Given) => ask(owner, 'PATCH', `/share/members/${STRANGER}`, { role })
  beforeEach(async () => {
    stranger = await signIn(env, STRANGER)
    await follow(await shareLink('read', 'open', ''), stranger)
    await follow(await shareLink('write', 'approval'), stranger)
    expect((await write(stranger)).status).toBe(403)
    expect((await acceptAccount()).status).toBe(200)
  })
  test('writes that note, and neither moves nor deletes it, nor writes another', async () => {
    expect((await write(stranger)).status).toBe(200)
    const other = await makeNote('other.md', '# Other\n')
    const refused = [
      ask(stranger, 'PUT', `/v1/notes/${note}`, { content: 'x', path: 'moved.md' }),
      ask(stranger, 'DELETE', `/v1/notes/${note}`),
      ask(stranger, 'PUT', `/v1/notes/${other}`, { content: 'x' }),
      ask(stranger, 'POST', `/v1/shared/${note}/notes`, { path: 'beside.md' }),
    ]
    expect((await Promise.all(refused)).map(({ status }) => status)).toEqual([403, 403, 403, 403])
    expect((await read(stranger, other)).status).toBe(200)
  })
  test('may only read that note too once the owner lowers the right on the space', async () => {
    await right('read')
    expect((await write(stranger)).status).toBe(200)
    await right('write')
    await right('read')
    expect((await write(stranger)).status).toBe(403)
    expect((await noteView()).members.map(({ role }) => role)).toEqual(['read'])
  })
  test('may only read that note too once the owner accepts a request to read the space', async () => {
    await right('write')
    env.db
      .prepare('insert into space_requests (space_id, email, item, role, created_at) values (?, ?, ?, ?, 1)')
      .run(space, STRANGER, '', 'read')
    expect((await ask(owner, 'POST', `/share/requests/${STRANGER}`)).status).toBe(200)
    expect((await write(stranger)).status).toBe(403)
    expect((await noteView()).members.map(({ role }) => role)).toEqual(['read'])
  })
})
describe('a guest session', () => {
  let guest: string
  const guestId = async () => (await noteView()).members[0]?.guest ?? ''
  beforeEach(async () => {
    guest = (await walked('write')).token
  })
  test.each([
    ['the storage it is using', 'GET', '/v1/usage'],
    ['the settings', 'GET', '/v1/settings'],
    ['writing a setting', 'PATCH', '/v1/settings', { attachments: 'beside' }],
    ['Recently deleted', 'GET', '/v1/trash'],
    ['emptying it', 'DELETE', '/v1/trash'],
    ['the connector', 'GET', '/v1/mcp/token'],
    ['issuing one', 'POST', '/v1/mcp/token', { readOnly: false }],
    ['making a space of its own', 'POST', '/v1/spaces', { name: 'Mine' }],
    ['reordering the rail', 'PUT', '/v1/spaces/order', { order: [] }],
    ['a blob of its own', 'PUT', `/v1/blobs/${'a'.repeat(64)}`],
    ['the versions of a note', 'GET', '/v1/notes/x/versions'],
    ['one of them', 'GET', '/v1/notes/x/versions/1'],
    ['the sessions', 'GET', '/v1/sessions'],
    ['ending every other one', 'DELETE', '/v1/sessions'],
    ['the devices', 'GET', '/v2/devices'],
  ] as [string, string, string, object?][])('is refused %s', async (_, method, path, body) => {
    const { status, json } = await ask(guest, method, path, body)
    expect([status, json.error]).toEqual([403, 'sign in to do that'])
  })
  test('cannot share the space it was lent, publish a note of it, rename it or delete it', async () => {
    for (const [method, path, body] of [
      ['GET', '/share'],
      ['DELETE', '/share/link'],
      ['POST', '/share/invite'],
      ['DELETE', `/share/members/${OWNER}`],
      ['DELETE', '/share/guests/anybody'],
      ['PUT', `/publish/${note}`],
      ['DELETE', `/publish/${note}`],
      ['PATCH', '', { name: 'Renamed' }],
      ['DELETE', ''],
    ] as [string, string, object?][]) {
      expect([403, 404], `${method} ${path}`).toContain((await ask(guest, method, path, body)).status)
    }
  })
  test('reaches no space no link gave it', async () => {
    const other = await makeSpace('Private')
    expect((await ask(guest, 'GET', `/v1/spaces/${other}/changes?since=0`)).status).toBe(404)
  })
  test('is over once it has run out', async () => {
    env.db.exec('update guest_sessions set expires_at = 1')
    expect((await me(guest)).status).toBe(401)
  })
  test('is over once it signs out, and the token opens nothing after (#519)', async () => {
    expect((await me(guest)).status).toBe(200)
    expect((await ask(guest, 'POST', '/v1/auth/signout')).status).toBe(200)
    expect((await me(guest)).status).toBe(401)
    expect(env.db.prepare('select * from guest_sessions').all()).toEqual([])
  })
  test('ends when the owner takes them out, and is nobody afterwards', async () => {
    await answer(await guestId(), 'DELETE')
    expect((await noteView()).members).toEqual([])
    expect((await read(guest)).status).toBe(401)
    expect((await ask(guest, 'GET', '/v1/spaces')).status).toBe(401)
  })
  test.each(['open', 'approval'] as const)('comes whole or not at all by an %s link', async (mode) => {
    const link = await shareLink('write', mode)
    const before = guests()
    env.db.exec("create trigger down before insert on guest_members begin select raise(abort, 'down'); end")
    expect((await follow(link, null, { name: 'Bo' })).status).toBe(500)
    expect(guests()).toBe(before)
  })
  test('is taken out whole or not at all', async () => {
    const id = await guestId()
    env.db.exec("create trigger down before delete on guests begin select raise(abort, 'down'); end")
    expect((await answer(id, 'DELETE')).status).toBe(500)
    expect((await noteView()).members).toHaveLength(1)
    expect((await read(guest)).status).toBe(200)
    env.db.exec('drop trigger down')
    expect((await answer(id, 'DELETE')).status).toBe(200)
    expect(guests()).toBe(0)
  })
  test('keeps the other note when one of two is taken away', async () => {
    const second = await makeNote('b.md', '')
    await follow(await shareLink('read', 'open', second), guest)
    await answer(await guestId(), 'DELETE')
    expect((await shared(guest)).map((one) => one.id)).toEqual([second])
  })
  test('narrows the moment the owner narrows it', async () => {
    await answer(await guestId(), 'PATCH', { role: 'read' })
    expect((await write(guest)).status).toBe(403)
  })
})
describe('a guest of the whole space, from before it asked for an account (lxorb/orden-issues#1973)', () => {
  test.each([
    ['a note', 'GET', () => `/v1/notes/${note}`],
    ['its paper', 'GET', () => `/v1/notes/${note}/paper`],
    ['what changed', 'GET', () => '/changes?since=0'],
    ['the feed', 'GET', () => `/v2/spaces/${space}/feed?since=0`],
    ['the search', 'POST', () => `/v2/spaces/${space}/search`, { query: { kind: 'all' }, terms: [], limit: 10 }],
    ['the index', 'POST', () => `/v2/spaces/${space}/index`, () => ({ ids: [note] })],
    ['a chat', 'POST', () => '/v2/chats', () => ({ space })],
    ['a tree', 'GET', () => `/v1/shared/${note}/tree`],
    ['writing a note', 'PUT', () => `/v1/notes/${note}`, { content: 'mine' }],
    ['making a note', 'POST', () => '/notes', { path: 'mine.md', content: '' }],
  ] as [string, string, () => string, (object | (() => object))?][])(
    'reaches nothing: %s',
    async (_, method, path, body) => {
      for (const role of ['write', 'read'] as const) {
        const { token } = await pastGuest(env, space, role)
        const { status, text } = await ask(token, method, path(), typeof body === 'function' ? body() : body)
        expect(status).toBe(404)
        expect(text).not.toContain('Plan')
      }
    },
  )
  test('lists no space, only the id of the one it has to sign in for, and is still somebody', async () => {
    const { token, id } = await pastGuest(env, space)
    const waiting = await pastGuest(env, space, 'read', { waiting: true })
    const listing = async (as: string) => (await ask(as, 'GET', '/v1/spaces')).json
    expect(await listing(token)).toEqual({ spaces: [], deleted: [], locked: [space] })
    expect(await listing(waiting.token)).toEqual({ spaces: [], deleted: [], locked: [] })
    expect(await listing(owner)).not.toHaveProperty('locked')
    expect(await shared(token)).toEqual([])
    expect((await me(token)).json.guest.id).toBe(id)
  })
  test('is told to sign in by the link, and is not let back in by it, nor is a guest of one note', async () => {
    const link = await shareLink('write', 'open', '')
    for (const token of [(await pastGuest(env, space)).token, (await walked('read')).token]) {
      const { status, json } = await follow(link, token)
      expect(status).toBe(403)
      expect(json).toEqual(SIGN_IN)
    }
    expect((await shareView()).members).toHaveLength(1)
  })
  test('is in again, at the role it had, once its device signs in', async () => {
    const { token } = await pastGuest(env, space, 'read')
    expect((await shareView()).members).toMatchObject([{ email: null, role: 'read', pending: true }])
    const account = await signIn(env, GUEST, token)
    expect((await railOf(account)).map((one) => [one.name, one.role])).toContainEqual([SHARED, 'read'])
    expect((await read(account)).status).toBe(200)
    expect((await shareView()).members).toMatchObject([{ email: GUEST, pending: false }])
  })
  test('that was still waiting waits as the account once its device signs in', async () => {
    const { token } = await pastGuest(env, space, 'write', { waiting: true })
    const account = await signIn(env, GUEST, token)
    expect((await shareView()).requests).toMatchObject([{ email: GUEST, guest: null, role: 'write' }])
    expect(await namesOf(account)).not.toContain(SHARED)
    expect(guests()).toBe(0)
  })
  test('that was let in is no longer asking as the account it signs in to', async () => {
    const account = await signIn(env, GUEST)
    await follow(await shareLink('read', 'approval'), account)
    expect((await noteView()).requests).toHaveLength(1)
    const { token } = await walked('write')
    await signIn(env, GUEST, token)
    expect(await noteView()).toMatchObject({ requests: [], members: [{ email: GUEST }] })
  })
  test('keeps the note it was given on its own', async () => {
    const { token, guest } = await walked('write')
    guestRow(guest.id, '', 'write')
    const other = await makeNote('other.md', 'x')
    expect((await read(token)).status).toBe(200)
    expect((await read(token, other)).status).toBe(404)
  })
})
describe('a guest becoming an account', () => {
  const ANOTHER = 'other2@example.com'
  async function inviteToMore(email: string, as = owner): Promise<string> {
    const more = await makeSpace('More', as)
    const sent = await mail(() => ask(as, 'POST', `/v1/spaces/${more}/share/invite`, { email, role: 'read' }))
    return /\/join\/([a-f0-9]+)/.exec(sent)?.[1] ?? ''
  }
  test('keeps what the device was given, when that device signs in, and is no ghost afterwards', async () => {
    const guest = await pastGuest(env, space)
    const token = await signIn(env, GUEST, guest.token)
    expect((await railOf(token)).map((one) => [one.name, one.role])).toEqual([
      ['Notes', 'owner'],
      [SHARED, 'write'],
    ])
    expect((await shareView()).members).toEqual([
      {
        id: expect.any(String),
        avatar: null,
        email: GUEST,
        guest: null,
        name: null,
        role: 'write',
        admin: false,
        pending: false,
        since: expect.any(Number) as number,
        lastSeen: null,
        place: null,
      },
    ])
    expect((await me(guest.token)).status).toBe(401)
    expect(guests()).toBe(0)
  })
  test('keeps the web pages it made, and a device already in the space hears of them', async () => {
    const guest = await pastGuest(env, space, 'write', { since: 1 })
    const made = await ask(guest.token, 'POST', '/notes', {
      path: 'Page.url',
      content: '[InternetShortcut]\r\nURL=https://svelte.dev/\r\n',
    })
    const id = made.json.note.id
    const account = await joined(env, owner, space, GUEST)
    const feed = async (since: number) =>
      (
        await ask<{ items: { id: string; deleted?: boolean }[]; cursor: number }>(
          account,
          'GET',
          `/v2/spaces/${space}/feed?since=${since}`,
        )
      ).json
    const before = await feed(0)
    expect(before.items.find((one) => one.id === id)?.deleted).toBe(true)
    const token = await signIn(env, GUEST, guest.token)
    expect((await read(token, id)).status).toBe(200)
    expect((await feed(before.cursor)).items.map((one) => one.id)).toEqual([id])
  })
  test('takes its seat along whole or not at all', async () => {
    const guest = await pastGuest(env, space)
    env.db.exec("create trigger no before delete on guest_members begin select raise(abort, 'down'); end")
    await signIn(env, GUEST, guest.token).catch(() => undefined)
    expect(env.db.prepare('select count(*) as many from space_members').get()).toEqual({ many: 0 })
    expect(guests()).toBe(1)
  })
  test('hands nothing to the account at an address a guest only typed, and all of it to its device', async () => {
    const asked = await pastGuest(env, space, 'write', { waiting: true, email: GUEST })
    const typed = await signIn(env, GUEST)
    expect(await namesOf(typed)).toEqual(['Notes'])
    expect((await shareView()).requests).toHaveLength(1)
    await letIn(asked.id)
    expect(await namesOf(await signIn(env, GUEST))).toEqual(['Notes'])
    expect((await read(typed)).status).toBe(404)
    expect(await namesOf(await signIn(env, GUEST, asked.token))).toEqual(['Notes', SHARED])
  })
  test('is not handed to whatever address an invitation it holds was mailed to, whoever sent it', async () => {
    const open = await pastGuest(env, space)
    const rival = await signIn(env, 'other@example.com')
    for (const [email, as] of [
      [GUEST, owner],
      [ANOTHER, rival],
    ] as const) {
      const link = await inviteToMore(email, as)
      const { status, json } = await follow(link, open.token)
      expect([status, json.error]).toEqual([403, 'that invitation was sent to another address'])
      expect(json.token).toBeUndefined()
      expect((await me(open.token)).json.guest.id).toBe(open.id)
      const token = await signIn(env, email)
      expect((await namesOf(token)).sort()).toEqual(['More', 'Notes'])
      expect((await read(token)).status).toBe(404)
      expect((await write(token)).status).toBe(404)
      expect((await ask(null, 'GET', `/v1/join/${link}`)).status).toBe(200)
    }
  })
  test('keeps what it had when the invitation is to the address it said it was at', async () => {
    const guest = await pastGuest(env, space, 'read', { waiting: true, email: GUEST })
    await letIn(guest.id)
    const { asked, joined, token } = await walkedIn(await inviteToMore(GUEST), GUEST, guest.token)
    expect(asked?.token).toBeUndefined()
    expect(joined.status).toBe(200)
    expect((await namesOf(token)).sort()).toEqual(['More', 'Notes', SHARED])
  })
  test('keeps what it had when the device signs in, then walks through the invitation', async () => {
    const open = await pastGuest(env, space)
    const link = await inviteToMore(GUEST)
    const token = await signIn(env, GUEST, open.token)
    expect((await follow(link, token)).status).toBe(200)
    expect((await namesOf(token)).sort()).toEqual(['More', 'Notes', SHARED])
  })
  test('makes no member of the owner who followed their own link', async () => {
    const guest = await pastGuest(env, space, 'read')
    await signIn(env, OWNER, guest.token)
    expect((await shareView()).members).toEqual([])
    expect((await me(guest.token)).status).toBe(401)
  })
})
