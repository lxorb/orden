import { beforeEach, describe, expect, test, vi } from 'vitest'
import { type PullResponse, type PushResponse, seedUpdate } from '@orden/sync-core'
import { TEXT } from '@orden/rooms'
import * as Y from 'yjs'
import { MOST_IN_A_SPACE, MOST_MEMBERS } from '../src/sync-server-engine/src/spaces/seats'
import { QUOTA } from '../src/sync-server/src/storage'
import { claimGuest, type User } from '../src/sync-server/src/api'
import {
  call,
  file,
  invitation,
  joined,
  type JoinView,
  mail,
  PAST_GUEST_SINCE,
  pastGuest,
  type Reply,
  revOf,
  type ShareView,
  signIn,
  testEnv,
  type TestEnv,
  type TrashView,
  rpc,
} from './harness'
import { framed, live } from './sync2'

type Given = 'write' | 'read'
type Mode = 'open' | 'approval'
const OWNER = 'owner@example.com'
const WRITER = 'writer@example.com'
const READER = 'reader@example.com'
const STRANGER = 'nobody@example.com'
const SHARED = 'Plans'
let env: TestEnv
let owner: string
let writer: string
let reader: string
let stranger: string
let space: string
let note: string
let guestWriter: string
let guestReader: string
let waitingGuest: string
let readingGuest: string
function ask<T = Reply>(token: string | null, method: string, path: string, body?: object) {
  return call<T>(env, path.startsWith('/v') ? path : `/v1/spaces/${space}${path}`, {
    method,
    ...(token && { token }),
    ...(body && { body }),
  })
}
const invite = (email: string, role: Given) => joined(env, owner, space, email, role)
const inviteLink = (email: string, role: Given) => invitation(env, owner, space, email, role)
const invited = (email: string, role: string, item = '') =>
  ask<ShareView>(owner, 'POST', `/share/invite${item && `?item=${item}`}`, { email, role })
const shared = async () => (await ask<ShareView>(owner, 'GET', '/share')).json
const follow = (link: string, token: string | null, body?: object) => ask(token, 'POST', `/v1/join/${link}`, body)
const seen = (link: string) => ask<JoinView>(null, 'GET', `/v1/join/${link}`)
const spacesOf = async (token: string) => (await ask(token, 'GET', '/v1/spaces')).json.spaces
const railOf = async (token: string) => (await spacesOf(token)).map((one) => one.name)
const setRole = (email: string, role: string) => ask(owner, 'PATCH', `/share/members/${email}`, { role })
const takeOut = (email: string) => ask(owner, 'DELETE', `/share/members/${email}`)
const admit = (email: string) => ask(owner, 'POST', `/share/requests/${email}`)
const write = (token: string, content: string) => ask(token, 'PUT', `/v1/notes/${note}`, { content })
const count = (from: string) => (env.db.prepare(`select count(*) as n from ${from}`).get() as { n: number }).n
async function shareLink(role: Given, mode: Mode): Promise<string> {
  const { json } = await ask<ShareView>(owner, 'PUT', '/share/link', { role, mode })
  const found = /\/join\/([a-f0-9]+)/.exec(json.link?.url ?? '')
  if (!found?.[1]) throw new Error('no link was made')
  return found[1]
}
const memberRow = (email: string, role: string, when = Date.now(), joinedAt: number | null = when) =>
  env.db
    .prepare('insert into space_members (space_id, email, role, joined_at, created_at) values (?, ?, ?, ?, ?)')
    .run(space, email, role, joinedAt, when)
const requestRow = (email: string, role: string, when: number) =>
  env.db
    .prepare('insert into space_requests (space_id, email, role, created_at) values (?, ?, ?, ?)')
    .run(space, email, role, when)
const blobRow = (email: string, hash: string, size: number, type: string) =>
  env.db
    .prepare(
      `insert into blobs (hash, user_id, size, type, created_at)
       values (?, (select id from users where email = ?), ?, ?, 1)`,
    )
    .run(hash, email, size, type)
beforeEach(async () => {
  env = testEnv()
  live(env)
  owner = await signIn(env, OWNER)
  stranger = await signIn(env, STRANGER)
  space = (await ask(owner, 'POST', '/v1/spaces', { name: SHARED })).json.space.id
  note = (await ask(owner, 'POST', '/notes', { path: 'plan.md', content: '# Plan\n' })).json.note.id
})
type Needs = Given | 'owner'
type Route = [
  what: string,
  needs: Needs,
  method: string,
  path: string | (() => string | Promise<string>),
  body?: object,
]
const FILE = file(4, 7)
async function fileEntry(): Promise<string> {
  await call(env, `/v2/blobs/${FILE.hash}`, {
    method: 'PUT',
    token: owner,
    raw: FILE.bytes,
    headers: { 'content-type': 'audio/webm' },
  })
  const made = { op: 'file', t: 'create', id: 'file', kind: 'file', parent: null, name: 'a.webm', seen: 0 }
  await ask(owner, 'POST', `/v2/spaces/${space}/ops`, { ops: [{ ...made, hash: FILE.hash }] })
  return `/v2/files/${space}/file`
}
const ROUTES: Route[] = [
  ['reading what changed', 'read', 'GET', '/changes?since=0'],
  ['reading a note', 'read', 'GET', () => `/v1/notes/${note}`],
  ['making a note', 'write', 'POST', '/notes', { path: 'new.md', content: 'hi' }],
  ['writing a note', 'write', 'PUT', () => `/v1/notes/${note}`, { content: 'changed' }],
  ['deleting a note', 'write', 'DELETE', () => `/v1/notes/${note}`],
  ['keeping bookmarks', 'read', 'PUT', '/bookmarks', { bookmarks: [] }],
  ['dressing the folders', 'write', 'PUT', '/icons', { icons: {} }],
  ['arranging the folders', 'write', 'PUT', '/arranged', { arranged: { '': ['b.md', 'a.md'] } }],
  ['drawing the graph', 'write', 'PUT', '/graph', { graph: {} }],
  ['leaving a note out of the search', 'write', 'PUT', '/excluded', { excluded: [] }],
  ['putting a note away', 'write', 'PUT', '/archived', { archived: { 'Plan.md': 1 } }],
  ['keeping the files beside the notes', 'write', 'PUT', '/files', { files: [] }],
  ["choosing the space's icon", 'write', 'PATCH', '', { icon: 'Book', tint: 'red' }],
  ['renaming the space with its icon', 'owner', 'PATCH', '', { name: 'X', icon: 'Book' }],
  ['renaming the space', 'owner', 'PATCH', '', { name: 'X' }],
  ['deleting the space', 'owner', 'DELETE', ''],
  ['publishing a note', 'owner', 'PUT', () => `/publish/${note}`, {}],
  ['unpublishing a note', 'owner', 'DELETE', () => `/publish/${note}`],
  ['reading who else is in it', 'read', 'GET', '/share'],
  ['inviting somebody', 'owner', 'POST', '/share/invite', { email: 'else@example.com', role: 'read' }],
  ["changing somebody's role", 'owner', 'PATCH', `/share/members/${READER}`, { role: 'write' }],
  ['taking somebody out', 'owner', 'DELETE', `/share/members/${READER}`],
  ['making the link', 'owner', 'PUT', '/share/link', { role: 'read', mode: 'open' }],
  ['revoking the link', 'owner', 'DELETE', '/share/link'],
  ['accepting a request', 'owner', 'POST', `/share/requests/${STRANGER}`],
  ['declining a request', 'owner', 'DELETE', `/share/requests/${STRANGER}`],
  ['letting a guest in', 'owner', 'POST', () => `/share/guests/${waitingGuest}`],
  ["changing a guest's role", 'owner', 'PATCH', () => `/share/guests/${readingGuest}`, { role: 'write' }],
  ['taking a guest out', 'owner', 'DELETE', () => `/share/guests/${readingGuest}`],
  ['reading what changed, the way sync v2 reads it', 'read', 'GET', () => `/v2/spaces/${space}/feed?since=0`],
  ['making the tree into rows', 'read', 'POST', () => `/v2/spaces/${space}/prepare`],
  ['fetching a file', 'read', 'GET', fileEntry],
  ['replacing a file', 'write', 'PUT', fileEntry, { hash: FILE.hash, base: FILE.hash }],
]
const RANK = { read: 0, write: 1, owner: 2 }
const HOLDERS: [as: string, role: Needs, token: () => string, guest?: true][] = [
  ['the owner', 'owner', () => owner],
  ['a writer', 'write', () => writer],
  ['a reader', 'read', () => reader],
  ['a guest of the whole space who could write (lxorb/orden-issues#1973)', 'write', () => guestWriter, true],
  ['a guest of the whole space who could read (lxorb/orden-issues#1973)', 'read', () => guestReader, true],
]
interface Item {
  status: number
  result: Record<string, unknown> | undefined
}
const plan = () => {
  const doc = new Y.Doc()
  Y.applyUpdateV2(doc, seedUpdate(note, 1, '# Plan\n'))
  return doc
}
const ITEMS: [what: string, needs: Given, go: (token: string) => Promise<Item>][] = [
  [
    'changing the tree',
    'write',
    async (token) => {
      const mine = token.slice(0, 8)
      const op = { op: `mk-${mine}`, t: 'mkdir', id: `f-${mine}`, parent: null, name: `F ${mine}`, seen: 0 }
      const { status, json } = await ask<{ results?: Item['result'][] }>(token, 'POST', `/v2/spaces/${space}/ops`, {
        ops: [op],
      })
      return { status, result: json.results?.[0] }
    },
  ],
  [
    'pushing what a device wrote',
    'write',
    async (token) => {
      const doc = plan()
      const base = Y.encodeStateVector(doc)
      doc.getText(TEXT).insert(0, 'x')
      const update = Y.encodeStateAsUpdateV2(doc, base)
      const { status, value } = await framed<PushResponse>(env, '/v2/docs/push', token, {
        docs: [{ id: note, push: `p-${token.slice(0, 8)}`, epoch: 1, seq: 1, base, update, at: 1 }],
      })
      return { status, result: value.docs[0] as Item['result'] }
    },
  ],
  [
    'pulling what a document says',
    'read',
    async (token) => {
      const { status, value } = await framed<PullResponse>(env, '/v2/docs/pull', token, {
        docs: [{ id: note, epoch: 1, sv: Y.encodeStateVector(new Y.Doc()) }],
      })
      return { status, result: value.docs[0] as Item['result'] }
    },
  ],
]
describe('every route that names a space', () => {
  beforeEach(async () => {
    writer = await invite(WRITER, 'write')
    reader = await invite(READER, 'read')
    guestWriter = (await pastGuest(env, space, 'write')).token
    const reading = await pastGuest(env, space, 'read')
    guestReader = reading.token
    readingGuest = reading.id
    await follow(await shareLink('read', 'approval'), stranger)
    waitingGuest = (await pastGuest(env, space, 'read', { waiting: true })).id
  })
  const kept: Route = [
    'keeping the other side of an answer as a version',
    'write',
    'POST',
    '/v2/docs/keep',
    { text: 'kept', device: 'Laptop' },
  ]
  for (const [what, needs, method, path, body] of [...ROUTES, kept]) {
    const go = async (token: string) => {
      const to = typeof path === 'string' ? path : await path()
      return (await ask(token, method, to, what === kept[0] ? { ...body, id: note } : body)).status
    }
    for (const [as, role, token, guest] of HOLDERS) {
      const allowed = RANK[role] >= RANK[needs] && !guest
      test(`${allowed ? 'lets' : 'refuses'} ${as} through ${what}`, async () => {
        const status = await go(token())
        if (allowed) expect(status).toBeLessThan(400)
        else expect(guest ? [403, 404] : [403]).toContain(status)
      })
    }
    test(`answers a stranger asking about ${what} with nothing at all`, async () => {
      expect(await go(stranger)).toBe(404)
    })
  }
  const nothing = ({ status, result }: Item) => {
    if (status === 200) expect(result).toMatchObject({ refused: 'gone' })
    else expect(status).toBe(404)
  }
  for (const [what, needs, go] of ITEMS) {
    for (const [as, role, token, guest] of HOLDERS) {
      const allowed = RANK[role] >= RANK[needs] && !guest
      test(`${allowed ? 'lets' : 'refuses'} ${as} through ${what}`, async () => {
        const answer = await go(token())
        if (guest) nothing(answer)
        else if (allowed) expect(answer.result).not.toHaveProperty('refused')
        else expect(answer.result).toMatchObject({ refused: 'role' })
        if (!guest) expect(answer.status).toBe(200)
      })
    }
    test(`answers a stranger asking about ${what} with nothing at all`, async () => nothing(await go(stranger)))
  }
})
test("a member with full access sets a shared space's icon for everyone in it, and the name stays the owner's", async () => {
  writer = await invite(WRITER, 'write')
  reader = await invite(READER, 'read')
  const set = await ask(writer, 'PATCH', '', { icon: 'Rocket', tint: 'blue' })
  expect(set.json.space).toMatchObject({ icon: 'Rocket', tint: 'blue', role: 'write' })
  expect(set.json.space.blog.dns).toEqual([])
  expect((await ask(writer, 'PATCH', '', { name: 'Theirs', icon: 'Book' })).status).toBe(403)
  for (const token of [owner, writer, reader]) {
    const listed = (await spacesOf(token)).find((one) => one.id === space)
    expect(listed).toMatchObject({ name: SHARED, icon: 'Rocket', tint: 'blue' })
  }
})
describe('the space listing', () => {
  const inRail = async (as: string) => (await spacesOf(as)).find((one) => one.id === space)
  test("marks the owner's space as shared once somebody is in it", async () => {
    expect(await inRail(owner)).toMatchObject({ role: 'owner', shared: false })
    await invite(READER, 'read')
    expect((await inRail(owner))?.shared).toBe(true)
  })
  test('carries a shared space after the account’s own, with the role given, and nothing of one nobody shared', async () => {
    reader = await invite(READER, 'read')
    await ask(reader, 'POST', '/v1/spaces', { name: 'Mine' })
    expect((await spacesOf(reader)).map((one) => [one.name, one.role, one.shared])).toEqual([
      ['Notes', 'owner', false],
      ['Mine', 'owner', false],
      [SHARED, 'read', true],
    ])
    expect(await railOf(stranger)).toEqual(['Notes'])
  })
  test('carries the marker for a shared space that was deleted', async () => {
    reader = await invite(READER, 'read')
    await ask(owner, 'DELETE', '')
    const { json } = await ask(reader, 'GET', '/v1/spaces')
    expect(json.spaces.map((one) => one.name)).toEqual(['Notes'])
    expect(json.deleted).toEqual([space])
  })
  test('reorders only what the account owns, so a rail cannot move somebody else’s', async () => {
    writer = await invite(WRITER, 'write')
    const mine = (await ask(writer, 'POST', '/v1/spaces', { name: 'Mine' })).json.space.id
    await ask(writer, 'PUT', '/v1/spaces/order', { order: [space, mine] })
    expect((await spacesOf(owner))[0]?.position).toBe(0)
  })
})
const memberView = (email: string, role: Given, pending: boolean) => ({
  id: pending ? null : (expect.any(String) as string),
  avatar: null,
  email,
  guest: null,
  name: null,
  role,
  admin: false,
  pending,
  since: pending ? null : (expect.any(Number) as number),
  lastSeen: null,
  place: null,
})
describe('an invitation', () => {
  test('puts the person in the space, waiting, and mails them a link', async () => {
    const sent = await mail(() => invited(READER, 'read'))
    expect(sent).toContain(READER)
    expect(sent).toContain(`shared the space ${SHARED} with you`)
    expect(sent).toMatch(/https:\/\/app\.orden\.so\/join\/[a-f0-9]{64}/)
    expect((await shared()).members).toEqual([memberView(READER, 'read', true)])
  })
  test('waits for the address to be proved before anybody has been in', async () => {
    const link = await inviteLink(READER, 'read')
    await follow(link, await signIn(env, READER))
    expect((await shared()).members[0]?.pending).toBe(false)
  })
  test('is waiting for somebody who had no account, under any spelling of the address', async () => {
    await invited('  Later@Example.COM ', 'write')
    const token = await signIn(env, 'later@example.com')
    expect((await spacesOf(token)).map((one) => [one.name, one.role])).toEqual([
      ['Notes', 'owner'],
      [SHARED, 'write'],
    ])
  })
  test('refuses an address that is not one, a role that is not one to give, and the owner', async () => {
    for (const [email, role, status, error] of [
      ['not an address', 'read', 400, 'enter a valid email address'],
      [OWNER, 'write', 409, 'this space is already yours'],
      [READER, 'owner', 400],
      [READER, 'Admin', 400],
      [READER, '', 400],
    ] as const) {
      const answer = await invited(email, role)
      expect(answer.status, `${email} ${role}`).toBe(status)
      if (error) expect((answer.json as unknown as Reply).error).toBe(error)
    }
  })
  test('mails one address at a time, and never says whether the mail went, which would say who else had mailed them', async () => {
    const sent = await mail(async () => {
      expect((await invited(READER, 'read')).json.mailed).toBeUndefined()
      expect((await invited(READER, 'write')).json.mailed).toBeUndefined()
    })
    expect(sent.match(/shared the space Plans with you/g)).toHaveLength(1)
    expect((await shared()).members[0]?.role).toBe('write')
  })
  test('stands, and still says nothing, when the message cannot go', async () => {
    env.MAIL_FROM = 'Orden <nib@nibeditor.com>'
    env.EMAIL = { send: () => Promise.reject(new Error('the sender is not answering')) }
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const response = await invited(STRANGER, 'read')
    quiet.mockRestore()
    expect(response.status).toBe(200)
    expect(response.json.members.some((one) => one.email === STRANGER)).toBe(true)
    expect(count("cached where scope = 'letter'")).toBe(1)
  })
  test('carries a space name that is one line, whatever the name holds', async () => {
    await ask(owner, 'PATCH', '', { name: 'Plans\r\nBcc: somebody@example.com' })
    const subject = /- (.*)/.exec(await mail(() => invited(READER, 'read')))?.[1]
    expect(subject).toBe('owner shared PlansBcc: somebody@example.com with you')
  })
  test('opens nothing when it reaches somebody else', async () => {
    const { status, json } = await follow(await inviteLink(READER, 'read'), stranger)
    expect(status).toBe(403)
    expect(json.error).toBe('that invitation was sent to another address')
  })
  test('says who it is from and what it offers, before anybody has signed in', async () => {
    const link = await inviteLink(READER, 'read')
    expect((await seen(link)).json.from).toBe('owner')
    await ask(owner, 'PATCH', '/v1/me', { name: 'Emil' })
    const offered = { kind: 'invite', space: SHARED, role: 'read', email: READER, asks: false, from: 'Emil' }
    expect((await seen(link)).json).toMatchObject(offered)
  })
  test('lets nobody in once it is taken back while being followed', async () => {
    const link = await inviteLink(STRANGER, 'write')
    env.justBefore(/into space_members|update space_members set joined_at/, () =>
      env.db.prepare('delete from space_members where email = ?').run(STRANGER),
    )
    expect((await follow(link, stranger)).status).toBe(404)
    expect(count(`space_members where email = '${STRANGER}'`)).toBe(0)
  })
  test('opens no sign-in by itself, however often it is followed', async () => {
    const link = await inviteLink('fresh@example.com', 'read')
    const before = count('sessions')
    for (const { status, json } of await Promise.all([follow(link, null), follow(link, null)])) {
      expect([status, json.code, 'token' in json]).toEqual([200, true, false])
    }
    expect(count('sessions')).toBe(before)
  })
  test('stops being a shortcut once it has run out', async () => {
    const link = await inviteLink(READER, 'read')
    env.db.exec('update space_members set expires_at = 1')
    expect((await seen(link)).status).toBe(404)
    expect(await railOf(await signIn(env, READER))).toEqual(['Notes', SHARED])
  })
})
describe('one person’s role', () => {
  beforeEach(async () => {
    reader = await invite(READER, 'read')
  })
  test('changes on its own and at once, leaving everybody else where they were', async () => {
    await invite(WRITER, 'read')
    expect((await write(reader, 'mine')).status).toBe(403)
    await setRole(READER, 'write')
    const { members } = await shared()
    expect(Object.fromEntries(members.map((one) => [one.email, one.role]))).toEqual({
      [WRITER]: 'read',
      [READER]: 'write',
    })
    expect((await write(reader, 'mine')).status).toBe(200)
  })
  test('cannot be raised to owner, nor given to somebody who is not in the space', async () => {
    expect((await setRole(READER, 'owner')).status).toBe(400)
    expect((await setRole(STRANGER, 'write')).status).toBe(404)
  })
  test.each([
    ['they let themselves out', () => ask(reader, 'DELETE', '/share/me')],
    ['they are taken out', () => takeOut(READER)],
  ])('ends when %s, and the space goes with it', async (_, leave) => {
    expect((await leave()).status).toBe(200)
    expect((await shared()).members).toEqual([])
    expect(await railOf(reader)).toEqual(['Notes'])
    expect((await ask(reader, 'GET', `/v1/notes/${note}`)).status).toBe(404)
  })
  test('is not something the owner can end, nor somebody who was never in it', async () => {
    const { status, json } = await ask(owner, 'DELETE', '/share/me')
    expect([status, json.error]).toEqual([409, 'this space is yours'])
    expect(await railOf(owner)).toEqual(['Notes', SHARED])
    expect((await ask(stranger, 'DELETE', '/share/me')).status).toBe(404)
  })
})
describe('as many people as one space holds', () => {
  const FULL = 'a shared space holds at most 10 people, the owner included'
  const SEATS = MOST_IN_A_SPACE - 1
  const HERE = () => `where space_id = '${space}'`
  function fillMembers(spare = 0, from = 0) {
    for (let one = from; one < SEATS - spare; one++) memberRow(`filler${one}@example.com`, 'read', Date.now() + one)
  }
  const seats = async () => (await shared()).seats
  const expectFull = ({ status, json }: { status: number; json: unknown }) =>
    expect([status, (json as Reply).error]).toEqual([409, FULL])
  test('is ten, the owner among them: an eleventh invitation is refused, the tenth not', async () => {
    expect(MOST_IN_A_SPACE).toBe(10)
    fillMembers(1)
    expect((await invited('tenth@example.com', 'read')).status).toBe(200)
    expectFull(await invited(STRANGER, 'read'))
    expect(await seats()).toEqual({ used: 10, most: 10 })
  })
  test('somebody already holding a seat is invited again, to another role, when it is full', async () => {
    fillMembers(1)
    await invited(STRANGER, 'read')
    const { json } = await invited(STRANGER, 'write')
    expect(json.members.find((one) => one.email === STRANGER)?.role).toBe('write')
  })
  test('an invitation asked for again before the next mail may go out keeps the link that was mailed', async () => {
    const link = await inviteLink(WRITER, 'write')
    expect((await invited(WRITER, 'read')).status).toBe(200)
    expect((await seen(link)).json).toMatchObject({ kind: 'invite', role: 'read' })
  })
  test('an invitation that ran out holds no seat', async () => {
    fillMembers(1)
    await invited(STRANGER, 'read')
    env.db.prepare('update space_members set expires_at = ? where email = ?').run(Date.now() - 1, STRANGER)
    expect(await seats()).toEqual({ used: 9, most: 10 })
    expect((await invited('tenth@example.com', 'read')).status).toBe(200)
  })
  test('counts the owner, members, invitations still open and guests let in, and nobody waiting', async () => {
    expect(await seats()).toEqual({ used: 1, most: 10 })
    await invite(WRITER, 'write')
    await inviteLink(READER, 'read')
    await pastGuest(env, space, 'read')
    await follow(await shareLink('read', 'approval'), stranger)
    await pastGuest(env, space, 'read', { waiting: true })
    expect(await seats()).toEqual({ used: 4, most: 10 })
  })
  test('an open link lets no account in when it is full', async () => {
    const link = await shareLink('write', 'open')
    fillMembers()
    expectFull(await follow(link, stranger))
    expect((await shared()).members).toHaveLength(SEATS)
  })
  test('somebody already in, or already invited, is still let in when it is full', async () => {
    const link = await shareLink('read', 'open')
    const invitation = await inviteLink(READER, 'write')
    fillMembers(2)
    await follow(link, stranger)
    const again = await follow(link, stranger)
    expect([again.status, again.json.space.role]).toEqual([200, 'read'])
    const redeemed = await follow(invitation, await signIn(env, READER))
    expect([redeemed.status, redeemed.json.space.role]).toEqual([200, 'write'])
  })
  test('lets nobody in past it when somebody else got in just before', async () => {
    const link = await shareLink('read', 'open')
    fillMembers(1)
    env.justBefore(/insert into space_members/, () => memberRow('quicker@example.com', 'read'))
    expectFull(await follow(link, stranger))
    expect(count(`space_members ${HERE()}`)).toBe(SEATS)
  })
  test('writes no more invitations than it holds when many are sent at once', async () => {
    fillMembers(1)
    const answers = await Promise.all([0, 1, 2, 3].map((one) => invited(`asked${one}@example.com`, 'read')))
    expect(count(`space_members ${HERE()}`)).toBe(SEATS)
    expect(answers.filter((one) => one.status === 409)).toHaveLength(3)
  })
  test('lets somebody wait when it is full, and refuses them only when they would be let in', async () => {
    const link = await shareLink('read', 'approval')
    fillMembers()
    expect((await follow(link, stranger)).json.waiting).toBe(true)
    expectFull(await admit(STRANGER))
    expect(count(`space_members ${HERE()}`)).toBe(SEATS)
    expect(count(`space_requests ${HERE()}`)).toBe(1)
  })
  test('keeps nobody waiting past what waits when somebody else asked just before', async () => {
    const link = await shareLink('read', 'approval')
    for (let one = 0; one < MOST_MEMBERS - 1; one++) requestRow(`waiting${one}@example.com`, 'read', Date.now() + one)
    env.justBefore(/insert into space_requests/, () => requestRow('quicker@example.com', 'read', Date.now()))
    expect((await follow(link, stranger)).status).toBe(429)
    expect(count(`space_requests ${HERE()}`)).toBe(MOST_MEMBERS)
  })
  test('lets a guest wait when it is full, and no waiting guest in', async () => {
    for (let one = 0; one < SEATS; one++) await pastGuest(env, space, 'read')
    const guest = (await pastGuest(env, space, 'read', { waiting: true })).id
    expectFull(await ask(owner, 'POST', `/share/guests/${guest}`))
    expect(count(`guest_members ${HERE()} and joined_at is not null`)).toBe(SEATS)
  })
  test('leaves a guest out who is declined just as they are let in elsewhere', async () => {
    const guest = (await pastGuest(env, space, 'read', { waiting: true })).id
    env.justBefore(/update guest_members set declined_at/, () =>
      env.db.prepare('update guest_members set joined_at = ? where guest_id = ?').run(Date.now(), guest),
    )
    await ask(owner, 'DELETE', `/share/guests/${guest}`)
    expect(count(`guest_members where guest_id = '${guest}' and joined_at is not null`)).toBe(0)
  })
  test('does not count a note shared on its own, and lets a full space share its notes', async () => {
    fillMembers()
    for (let one = 0; one < 12; one++) {
      expect((await invited(`reader${one}@example.com`, 'read', note)).status).toBe(200)
    }
    const { json } = await ask<ShareView>(owner, 'GET', `/share?item=${note}`)
    expect(json.members).toHaveLength(12)
    expect(json.seats).toBeNull()
    expect(await seats()).toEqual({ used: 10, most: 10 })
  })
  test('a space that held more before keeps them all, and takes nobody new until there is a seat', async () => {
    fillMembers(-3)
    expect((await shared()).members).toHaveLength(12)
    expect(await seats()).toEqual({ used: 13, most: 10 })
    expect((await invited(STRANGER, 'read')).status).toBe(409)
    for (const one of [0, 1, 2, 3]) await takeOut(`filler${one}@example.com`)
    expect(await seats()).toEqual({ used: 9, most: 10 })
    expect((await invited(STRANGER, 'read')).status).toBe(200)
  })
  test('is far less than one note holds, which is counted apart from it', async () => {
    for (let one = 0; one < MOST_MEMBERS; one++) memberRow(`filler${one}@example.com`, 'read')
    env.db.prepare('update space_members set item = ?').run(note)
    const { status, json } = await invited(STRANGER, 'read', note)
    expect([status, (json as unknown as Reply).error]).toEqual([409, 'that is as many people as one space holds'])
    expect(await seats()).toEqual({ used: 1, most: 10 })
  })
})
describe('a share link', () => {
  test('lets anybody who proves an address in, when it is open', async () => {
    expect((await shared()).link).toBeNull()
    const joining = await follow(await shareLink('write', 'open'), stranger)
    expect([joining.status, joining.json.space.role]).toEqual([200, 'write'])
    expect((await write(stranger, 'from the link')).status).toBe(200)
  })
  test('says no more than the name of the space to somebody who has not signed in, and lets them in nowhere (lxorb/orden-issues#1973)', async () => {
    const said = { kind: 'link', space: SHARED, note: null, role: null, email: null, asks: false, from: null }
    for (const mode of ['open', 'approval'] as const) {
      const link = await shareLink('write', mode)
      expect((await seen(link)).json).toEqual({ ...said, signIn: true })
      const { status, json } = await follow(link, null, { name: 'Wren' })
      expect(status).toBe(403)
      expect(json).toEqual({ error: 'sign in to join this space', signIn: true })
    }
    expect(count('guests')).toBe(0)
    expect((await shared()).requests).toEqual([])
  })
  test('asks first when it is set to: the owner is told, and the person waits outside', async () => {
    const link = await shareLink('read', 'approval')
    let answer: Reply | undefined
    const sent = await mail(async () => {
      answer = (await follow(link, stranger)).json
    })
    expect(answer).toMatchObject({ waiting: true, from: 'owner' })
    expect(answer?.space).toBeUndefined()
    expect(sent).toContain(OWNER)
    expect(sent).toContain(`would like to join ${SHARED}`)
    const { requests, members } = await shared()
    expect(requests.map((one) => [one.email, one.role])).toEqual([[STRANGER, 'read']])
    expect(members).toEqual([])
    expect((await ask(stranger, 'GET', `/v1/notes/${note}`)).status).toBe(404)
  })
  test('lets somebody in once the owner accepts, at the role it offered when they asked', async () => {
    await follow(await shareLink('write', 'approval'), stranger)
    await shareLink('read', 'approval')
    await admit(STRANGER)
    expect(await shared()).toMatchObject({ requests: [], members: [memberView(STRANGER, 'write', false)] })
    expect((await write(stranger, 'let in')).status).toBe(200)
  })
  test('accepting says they have arrived even over a membership that was waiting', async () => {
    memberRow(STRANGER, 'read', Date.now(), null)
    requestRow(STRANGER, 'write', Date.now())
    expect((await shared()).members[0]?.pending).toBe(true)
    await admit(STRANGER)
    expect(await shared()).toMatchObject({ requests: [], members: [memberView(STRANGER, 'write', false)] })
  })
  test('who asked and then came in by an open link is no longer asking', async () => {
    await follow(await shareLink('read', 'approval'), stranger)
    await follow(await shareLink('read', 'open'), stranger)
    expect(await shared()).toMatchObject({ requests: [], members: [memberView(STRANGER, 'read', false)] })
  })
  test('leaves them outside when the owner declines', async () => {
    await follow(await shareLink('read', 'approval'), stranger)
    await ask(owner, 'DELETE', `/share/requests/${STRANGER}`)
    expect(await shared()).toMatchObject({ requests: [], members: [] })
  })
  test('that was closed never opens again', async () => {
    const closed = await shareLink('read', 'open')
    const asking = await shareLink('read', 'approval')
    expect(asking).not.toBe(closed)
    expect(await shareLink('write', 'approval')).toBe(asking)
    expect(await shareLink('read', 'open')).toBe(asking)
    expect((await seen(closed)).status).toBe(404)
    expect((await follow(closed, stranger)).status).toBe(404)
    expect((await follow(asking, stranger)).status).toBe(200)
  })
  test('stays the same link until it is closed, and is a fresh one after it was revoked', async () => {
    const first = await shareLink('read', 'approval')
    expect(await shareLink('read', 'open')).toBe(first)
    expect(await shareLink('write', 'open')).toBe(first)
    expect((await shared()).link).toMatchObject({ role: 'write', mode: 'open' })
    await ask(owner, 'DELETE', '/share/link')
    expect((await shared()).link).toBeNull()
    for (const nothing of [first, 'deadbeef']) {
      expect((await seen(nothing)).status).toBe(404)
      expect((await follow(nothing, stranger)).status).toBe(404)
    }
    expect(await shareLink('read', 'open')).not.toBe(first)
  })
  test('hands the owner their own space rather than making them a member of it', async () => {
    expect((await follow(await shareLink('read', 'open'), owner)).json.space.role).toBe('owner')
    expect((await shared()).members).toEqual([])
  })
  test('refuses a mode that is not one', async () => {
    expect((await ask(owner, 'PUT', '/share/link', { role: 'read', mode: 'sometimes' })).status).toBe(400)
  })
})
describe('what a member keeps in a shared space', () => {
  beforeEach(async () => {
    writer = await invite(WRITER, 'write')
  })
  test('a note counts against the owner of the space, and is refused once the owner has no room', async () => {
    const used = async (token: string) => (await ask(token, 'GET', '/v1/usage')).json.used
    const [before, theirs] = [await used(owner), await used(writer)]
    const make = (path: string) => ask(writer, 'POST', '/notes', { path, content: 'x'.repeat(500) })
    await make('theirs.md')
    expect([await used(owner), await used(writer)]).toEqual([before + 500, theirs])
    blobRow(OWNER, 'f'.repeat(64), QUOTA, 'image/png')
    expect((await make('more.md')).status).toBe(507)
  })
  test('a PDF of somebody else is not dropped by a writer without its bytes, and one nobody keeps is left out', async () => {
    const files = (as: string, list: object[]) => ask(as, 'PUT', '/files', { files: list })
    const theirs = { path: 'paper.pdf', hash: 'a'.repeat(64) }
    const mine = { path: 'notes.pdf', hash: 'b'.repeat(64) }
    blobRow(OWNER, theirs.hash, 10, 'application/pdf')
    await files(owner, [theirs])
    expect((await files(writer, [theirs, mine])).json).toMatchObject({ files: [theirs], missing: [mine.hash] })
    blobRow(WRITER, mine.hash, 10, 'application/pdf')
    expect((await files(writer, [theirs, mine])).json).toMatchObject({ files: [theirs, mine], missing: [] })
  })
})
describe('recently deleted in a shared space', () => {
  const trash = async (token: string) => (await ask<TrashView>(token, 'GET', '/v1/trash')).json
  beforeEach(async () => {
    writer = await invite(WRITER, 'write')
  })
  test('is the owner’s alone, whoever deleted the note', async () => {
    await ask(writer, 'DELETE', `/v1/notes/${note}`)
    expect((await trash(writer)).notes).toEqual([])
    const back = `/v1/trash/notes/${note}/restore`
    expect((await ask(writer, 'POST', back)).status).toBe(404)
    expect((await ask(writer, 'DELETE', `/v1/trash/notes/${note}`)).status).toBe(404)
    await ask(writer, 'DELETE', '/v1/trash')
    expect((await trash(owner)).notes.map((one) => one.path)).toEqual(['plan.md'])
    expect((await ask(owner, 'POST', back)).status).toBe(200)
  })
  const named = async () => {
    const { notes, folders } = await trash(owner)
    return Object.fromEntries([...notes, ...(folders ?? [])].map((one) => [one.path, one.deletedBy ?? null]))
  }
  let sent = 0
  const ops = (token: string, ...list: object[]) =>
    ask(token, 'POST', `/v2/spaces/${space}/ops`, { ops: list.map((one) => ({ op: `gone${++sent}`, ...one })) })
  const seen = Number.MAX_SAFE_INTEGER
  test('names who deleted a note or a folder when it was somebody else, signed out since or not', async () => {
    env.db.prepare("update users set name = 'Wren' where email = ?").run(WRITER)
    const mine = (await ask(owner, 'POST', '/notes', { path: 'mine.md', content: '# Mine' })).json.note.id
    await ask(owner, 'POST', `/v2/spaces/${space}/prepare`)
    await ops(
      owner,
      { t: 'mkdir', id: 'trip', parent: null, name: 'Trip', seen: 0 },
      { t: 'create', id: 'day', kind: 'note', parent: 'trip', name: 'Day.md', seen: 0 },
      { t: 'create', id: 'loose', kind: 'note', parent: null, name: 'Loose.md', seen: 0 },
    )
    await ask(writer, 'DELETE', `/v1/notes/${note}`)
    await ops(writer, { t: 'delete', id: 'trip', seen }, { t: 'delete', id: 'loose', seen })
    await ops(
      writer,
      { t: 'create', id: 'brief', kind: 'note', parent: null, name: 'Brief.md', seen: 0 },
      { t: 'delete', id: 'brief', seen },
    )
    await ask(owner, 'DELETE', `/v1/notes/${mine}`)
    const all = { 'plan.md': 'Wren', Trip: 'Wren', 'Trip/Day.md': 'Wren', 'Loose.md': 'Wren', 'Brief.md': 'Wren' }
    expect(await named()).toEqual({ ...all, 'mine.md': null })
    await ask(writer, 'POST', '/v1/auth/signout')
    expect((await ask(writer, 'GET', '/v1/me')).status).toBe(401)
    expect(await named()).toEqual({ ...all, 'mine.md': null })
  })
  test('names whoever deleted it last, once it was back in between', async () => {
    env.db.prepare("update users set name = 'Wren' where email = ?").run(WRITER)
    await ask(writer, 'DELETE', `/v1/notes/${note}`)
    await ask(owner, 'POST', `/v1/trash/notes/${note}/restore`)
    expect(env.db.prepare('select deleted_by from notes where id = ?').get(note)).toEqual({ deleted_by: null })
    await ask(owner, 'DELETE', `/v1/notes/${note}`)
    expect(await named()).toEqual({ 'plan.md': null })
  })
  test('names a guest, by the account the guest has since', async () => {
    const guest = await pastGuest(env, space, 'write', { since: PAST_GUEST_SINCE - 1 })
    env.db.prepare("update guests set name = 'Owl' where id = ?").run(guest.id)
    await ask(owner, 'POST', `/v2/spaces/${space}/prepare`)
    await ops(guest.token, { t: 'mkdir', id: 'nest', parent: null, name: 'Nest', seen: 0 })
    const egg = (await ask(guest.token, 'POST', '/notes', { path: 'Egg.md', content: 'warm' })).json.note.id
    await ops(guest.token, { t: 'rename', id: egg, name: 'Hatched.md', seen })
    await ops(guest.token, { t: 'delete', id: 'nest', seen })
    await ask(guest.token, 'DELETE', `/v1/notes/${note}`)
    expect(await named()).toEqual({ 'plan.md': 'Owl', Nest: 'Owl' })
    await signIn(env, 'owl@example.com')
    env.db.prepare("update users set name = 'Ola' where email = 'owl@example.com'").run()
    const elsewhere = (await ask(owner, 'POST', '/v1/spaces', { name: 'Left' })).json.space.id
    const left = await ask(owner, 'POST', `/v1/spaces/${elsewhere}/notes`, { path: 'left.md', content: '' })
    await ask(owner, 'DELETE', `/v1/notes/${left.json.note.id}`)
    env.db.prepare('update notes set deleted_by = ? where id = ?').run(guest.id, left.json.note.id)
    await claimGuest(env, guest.id, env.db.prepare("select * from users where name = 'Ola'").get() as User)
    expect(await named()).toEqual({ 'plan.md': 'Ola', Nest: 'Ola', 'left.md': 'Ola' })
    const { versions } = (await ask<{ versions: { by: string }[] }>(owner, 'GET', `/v1/notes/${egg}/versions`)).json
    expect(versions.map((one) => one.by)).toEqual(['Ola'])
    const { events } = (
      await ask<{ events: { kind: string; by: { name: string } }[] }>(owner, 'GET', `/v1/notes/${egg}/activity`)
    ).json
    expect(events.map((one) => [one.kind, one.by.name])).toEqual([
      ['renamed', 'Ola'],
      ['created', 'Ola'],
    ])
  })
  test('keeps the space itself the owner’s to restore', async () => {
    await ask(owner, 'DELETE', '')
    expect((await trash(writer)).spaces).toEqual([])
  })
})
describe('the connector in a shared space', () => {
  async function tool(session: string, name: string, args: Record<string, unknown> = {}) {
    const { token } = (await ask(session, 'POST', '/v1/mcp/token', { readOnly: false })).json
    const { json } = await rpc(env, token, 'tools/call', { name, arguments: args })
    return json.result.content[0]?.text
  }
  test('lists and opens what was shared, in the role it was shared, and nothing nobody shared', async () => {
    writer = await invite(WRITER, 'write')
    reader = await invite(READER, 'read')
    const at = { space: SHARED, path: 'plan.md' }
    const untrusted = (from: string, text: string) => `<untrusted source="${from}">\n${text}\n</untrusted>`
    expect(await tool(writer, 'list_spaces')).toBe(`Notes\n${untrusted('spaces shared with you', SHARED)}`)
    expect(await tool(stranger, 'list_spaces')).toBe('Notes')
    expect(await tool(reader, 'read_note', at)).toBe(untrusted(`shared space ${SHARED}`, '# Plan\n'))
    const rewriting = { ...at, content: 'rewritten', if_rev: revOf('# Plan\n') }
    expect(await tool(reader, 'write_note', rewriting)).toBe(`${SHARED} was shared with you to read, not to write.`)
    expect(await tool(writer, 'write_note', rewriting)).toBe('Saved plan.md.')
  })
})
