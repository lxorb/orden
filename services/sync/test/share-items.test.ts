import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { subprotocol } from '@orden/rooms'
import { QUOTA } from '../src/sync-server/src/storage'
import { spacesFor } from '../src/sync-server-machines/src/mcp/tools'
import { MOST_ITEMS } from '../src/sync-server-engine/src/spaces/space'
import { purgeExpired } from '../src/sync-server-engine/src/trash'
import { call, joined, mail, type Reply, signIn, testEnv, type JoinView, type ShareView, type TestEnv } from './harness'
import { doorway } from './room'

type Given = 'write' | 'read'
const OWNER = 'owner@example.com'
const FRIEND = 'friend@example.com'
const READER = 'reader@example.com'
const STRANGER = 'nobody@example.com'
const SHARED_NOTE = 'plans/meeting.md'
interface SharedView {
  shared: { id: string }[]
}
let env: TestEnv
let owner: string
let space: string
let note: string
let other: string
let canvas: string
function ask<T = Reply>(token: string | null, method: string, path: string, body?: object) {
  return call<T>(env, path.startsWith('/v') ? path : `/v1/spaces/${space}${path}`, {
    method,
    ...(token && { token }),
    ...(body && { body }),
  })
}
const makeNote = async (path: string, content: string): Promise<string> =>
  (await ask(owner, 'POST', '/notes', { path, content })).json.note.id
const sheet = async (item = note) => (await ask<ShareView>(owner, 'GET', `/share?item=${item}`)).json
const wholeSheet = async () => (await ask<ShareView>(owner, 'GET', '/share')).json
const given = (email: string, role: Given, item = note) => joined(env, owner, space, email, role, { item })
const invited = (email: string, role: Given, item = '', as = owner) =>
  ask(as, 'POST', `/share/invite${item && `?item=${item}`}`, { email, role })
const linked = (item = note, role: Given = 'read', mode = 'open') =>
  ask<ShareView>(owner, 'PUT', `/share/link?item=${item}`, { role, mode })
const read = (as: string, id = note) => ask(as, 'GET', `/v1/notes/${id}`)
const write = async (as: string, body: object, id = note) =>
  (await ask(as, 'PUT', `/v1/notes/${id}`, { baseVersion: (await read(owner, id)).json.note.version, ...body })).status
const handed = async (as: string) => (await ask<SharedView>(as, 'GET', '/v1/shared')).json.shared.map((one) => one.id)
const listed = async () => (await ask(owner, 'GET', '/v1/spaces')).json.spaces.find((one) => one.id === space)
const follow = (link: string, token: string | null, body?: object) => ask(token, 'POST', `/v1/join/${link}`, body)
async function itemLink(role: Given, mode: 'open' | 'approval'): Promise<string> {
  const found = /\/join\/([a-f0-9]+)/.exec((await linked(note, role, mode)).json.link?.url ?? '')
  if (!found?.[1]) throw new Error('no link was made')
  return found[1]
}
async function begin(over: Parameters<typeof testEnv>[0] = {}) {
  env = testEnv(over)
  owner = await signIn(env, OWNER)
  await ask(owner, 'PATCH', '/v1/me', { name: 'Emil' })
  space = (await ask(owner, 'POST', '/v1/spaces', { name: 'Plans' })).json.space.id
  note = await makeNote(SHARED_NOTE, '# The meeting\n')
  other = await makeNote('plans/private.md', '# Not yours\n')
  canvas = await makeNote('plans/board.canvas', '{"nodes":[]}')
}
beforeEach(() => begin())
afterEach(() => env.close())
describe('a share about one file', () => {
  test('is a membership that says which file it is about, and leaves the space shared with nobody', async () => {
    await given(FRIEND, 'write')
    const about = await sheet()
    expect(about.item).toEqual({ id: note, path: SHARED_NOTE })
    expect(about.members.map((one) => [one.email, one.role, one.pending])).toEqual([[FRIEND, 'write', false]])
    expect(await wholeSheet()).toMatchObject({ item: null, members: [] })
    expect(await listed()).toMatchObject({ shared: false, sharedItems: [note] })
  })
  test('names the file rather than the space in the mail it sends', async () => {
    const sent = await mail(() => invited(FRIEND, 'read', note))
    expect(sent).toContain('Emil shared meeting with you')
    expect(sent).toContain('shared the note meeting')
    expect(sent).not.toContain('shared the space')
  })
  test('is refused about a note that is not a live note of this space', async () => {
    const elsewhere = (await ask(owner, 'POST', '/v1/spaces', { name: 'Other' })).json.space.id
    const far = { path: 'far.md', content: 'x' }
    const theirs = (await ask(owner, 'POST', `/v1/spaces/${elsewhere}/notes`, far)).json.note.id
    await ask(owner, 'DELETE', `/v1/notes/${other}`)
    for (const item of [theirs, 'nonsense', other]) {
      expect((await ask(owner, 'GET', `/share?item=${item}`)).status, item).toBe(404)
    }
  })
  test('is the owner’s alone to make', async () => {
    await invited(FRIEND, 'write')
    const writer = await signIn(env, FRIEND)
    expect((await ask(writer, 'GET', `/share?item=${note}`)).status).toBe(403)
    expect((await invited(STRANGER, 'read', note, writer)).status).toBe(403)
  })
})
describe('somebody who was handed one file', () => {
  let friend: string
  beforeEach(async () => {
    friend = await given(FRIEND, 'write')
  })
  test('reads it and writes in it, and a reader only reads', async () => {
    expect((await read(friend)).json.content).toBe('# The meeting\n')
    expect(await write(friend, { content: '# The meeting\n\nand a line' })).toBe(200)
    expect((await read(owner)).json.content).toBe('# The meeting\n\nand a line')
    const reader = await given(READER, 'read', canvas)
    expect((await read(reader, canvas)).status).toBe(200)
    expect(await write(reader, { content: '{"nodes":[1]}' }, canvas)).toBe(403)
  })
  test('cannot reach one thing about the space it came out of, nor its other files', async () => {
    const spaces = (await ask(friend, 'GET', '/v1/spaces')).json.spaces
    expect(spaces.some((one) => one.id === space)).toBe(false)
    for (const [method, path] of [
      ['GET', '/changes'],
      ['GET', '/share'],
      ['POST', '/notes'],
      ['PUT', '/bookmarks'],
      ['DELETE', '/share/me'],
      ['GET', `/v1/notes/${other}`],
      ['GET', `/v1/notes/${canvas}`],
    ] as const) {
      expect((await ask(friend, method, path, method === 'GET' ? undefined : {})).status, path).toBe(404)
    }
    const who = (await ask(friend, 'GET', '/v1/me')).json.user.id
    expect((await spacesFor(env, who)).map((one) => one.id)).not.toContain(space)
  })
  test('cannot move it or take it away', async () => {
    expect(await write(friend, { path: 'plans/renamed.md', content: 'x' })).toBe(403)
    expect((await ask(friend, 'DELETE', `/v1/notes/${note}`)).status).toBe(403)
    expect((await read(owner)).json.note).toMatchObject({ path: SHARED_NOTE, deleted: false })
  })
  test('finds it listed as one file with a name and an owner', async () => {
    const { json } = await ask<SharedView>(friend, 'GET', '/v1/shared')
    expect(json.shared).toEqual([
      expect.objectContaining({
        id: note,
        path: SHARED_NOTE,
        name: 'meeting',
        role: 'write',
        owner: expect.objectContaining({ name: 'Emil' }),
        space: expect.objectContaining({ id: space, name: 'Plans' }),
      }),
    ])
  })
  test('writes against the room of whoever owns the space', async () => {
    env.db.exec(`update notes set size = ${String(QUOTA)} where id = '${other}'`)
    expect(await write(friend, { content: '# The meeting\n\nand a much longer line than before' })).toBe(507)
  })
})
test('the room door opens the shared file to the person handed it, and no other file, at the stronger of two roles', async () => {
  const door = doorway()
  env.close()
  await begin({ ROOMS: door.ROOMS })
  const enter = (token: string, id: string) =>
    call(env, `/rooms/${id}`, { headers: { upgrade: 'websocket', 'sec-websocket-protocol': subprotocol(token) } })
  const friend = await given(FRIEND, 'write')
  const reader = await given(READER, 'read')
  const both = await joined(env, owner, space, STRANGER, 'read')
  await invited(STRANGER, 'write', note)
  for (const [who, token, writes] of [
    ['writer', friend, 'yes'],
    ['reader', reader, 'no'],
    ['reader of the space, writer of the note', both, 'yes'],
  ] as const) {
    expect((await enter(token, note)).status, who).toBe(200)
    expect(door.asked.at(-1)?.get('x-orden-write'), who).toBe(writes)
    expect(door.asked.at(-1)?.get('x-orden-space'), who).toBe(space)
  }
  expect((await enter(friend, other)).status).toBe(404)
})
describe('a link to one file', () => {
  test('says what it is about before there is a session to have', async () => {
    const { json } = await ask<JoinView>(null, 'GET', `/v1/join/${await itemLink('read', 'open')}`)
    expect(json).toMatchObject({ space: 'Plans', note: 'meeting', role: 'read', from: 'Emil' })
  })
  test('hands out a guest who holds that file and nothing else, and keeps it as the account', async () => {
    const walked = await follow(await itemLink('write', 'open'), null, { device: 'Windows' })
    expect(walked.status).toBe(200)
    expect(walked.json.space).toBeUndefined()
    const guest = walked.json.token
    expect(await handed(guest)).toEqual([note])
    expect((await ask(guest, 'GET', '/v1/spaces')).json.spaces).toEqual([])
    expect((await read(guest, other)).status).toBe(404)
    expect((await read(guest)).status).toBe(200)
    expect(await write(guest, { content: 'from a guest' })).toBe(200)
    expect(await handed(await signIn(env, FRIEND, guest))).toEqual([note])
  })
  test('waits on the owner, about that file, when it asks first', async () => {
    const link = await itemLink('read', 'approval')
    const asked = (await follow(link, null, { name: 'Ada' })).json
    expect(asked.waiting).toBe(true)
    expect((await wholeSheet()).requests).toEqual([])
    const { requests } = await sheet()
    expect(requests.map((one) => one.name)).toEqual(['Ada'])
    await ask(owner, 'POST', `/share/guests/${requests[0]?.guest ?? ''}?item=${note}`)
    expect((await follow(link, asked.token)).json.waiting).toBeUndefined()
    expect(await handed(asked.token)).toEqual([note])
  })
})
describe('ending a share about one file', () => {
  test.each([
    ['the owner takes them out', () => ask(owner, 'DELETE', `/share/members/${FRIEND}?item=${note}`)],
    ['they let themselves out', (friend: string) => ask(friend, 'DELETE', `/v1/shared/${note}`)],
  ])('makes the file private again at once when %s', async (_, end) => {
    const friend = await given(FRIEND, 'write')
    expect((await end(friend)).status).toBe(200)
    expect((await read(friend)).status).toBe(404)
    expect(await handed(friend)).toEqual([])
    expect((await listed())?.sharedItems).toEqual([])
  })
  test('stops the link opening anything once it is revoked', async () => {
    const link = await itemLink('write', 'open')
    await ask(owner, 'DELETE', `/share/link?item=${note}`)
    expect((await follow(link, null, {})).status).toBe(404)
  })
  test('answers the same for a file nobody handed them', async () => {
    const friend = await given(FRIEND, 'write')
    const stranger = await signIn(env, STRANGER)
    const real = await ask(stranger, 'DELETE', `/v1/shared/${note}`)
    const madeUp = await ask(stranger, 'DELETE', '/v1/shared/not-a-note-at-all')
    expect([real.status, madeUp.status]).toEqual([200, 200])
    expect(madeUp.json).toEqual(real.json)
    expect(await handed(friend)).toEqual([note])
  })
  test('comes with a file purged from Recently deleted', async () => {
    await given(FRIEND, 'write')
    await itemLink('read', 'open')
    await ask(owner, 'DELETE', `/v1/notes/${note}`)
    env.db.exec(`update notes set deleted_at = 1 where id = '${note}'`)
    await purgeExpired(env, Date.now())
    for (const table of ['space_members', 'space_links']) {
      expect(env.db.prepare(`select * from ${table} where item = ?`).all(note), table).toEqual([])
    }
  })
})
describe('how many files one space shares on their own', () => {
  const holdLink = (item: string) =>
    env.db
      .prepare(
        `insert into space_links (space_id, item, token, role, mode, created_at)
         values (?, ?, ?, 'read', 'open', 1)`,
      )
      .run(space, item, `token-${item}`)
  test('is bounded, and one already shared may still change', async () => {
    await linked()
    for (let made = 1; made < MOST_ITEMS; made++) holdLink(`held-${made}`)
    expect((await linked(canvas)).status).toBe(409)
    expect((await linked(note, 'write', 'approval')).status).toBe(200)
  })
  test('holds that bound when another file is shared at the same moment', async () => {
    const items = () =>
      env.db
        .prepare(
          `select item from space_links where space_id = ?1
           union select item from space_members where space_id = ?1 and item <> ''`,
        )
        .all(space).length
    for (let made = 1; made < MOST_ITEMS; made++) holdLink(`held-${made}`)
    for (const [sql, share] of [
      [/insert into space_links/, () => linked()],
      [/insert into space_members/, () => invited(FRIEND, 'read', note)],
    ] as const) {
      env.justBefore(sql, () => holdLink('quicker'))
      const { status, json } = await share()
      expect([status, (json as Reply).error]).toEqual([409, 'that is as many notes as one space shares on their own'])
      expect(items()).toBe(MOST_ITEMS)
      env.db.prepare("delete from space_links where item = 'quicker'").run()
    }
  })
})
