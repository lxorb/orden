import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { call, joined, type ShareView, signIn, testEnv, type TestEnv } from './harness'
import { live } from './sync2'

const OWNER = 'owner@example.com'
const FRIEND = 'friend@example.com'
const READER = 'reader@example.com'
const MEMBER = 'member@example.com'
const WRITER = 'writer@example.com'
let env: TestEnv
let owner: string
let space: string
let other: string
let shown: string
let mine: string
let elsewhere: string
let tokens: Record<'friend' | 'reader' | 'member' | 'writer' | 'guest' | 'stranger', string>
let seed = 0
const kept = new Map<string, Uint8Array>()
async function picture(token: string, into?: string, type = 'image/png'): Promise<string> {
  seed += 1
  const bytes = new Uint8Array([137, 80, 78, 71, seed, 7, 7])
  const hash = createHash('sha256').update(bytes).digest('hex')
  kept.set(hash, bytes)
  const put = await call(env, `/v1/blobs/${hash}${into ? `?space=${into}` : ''}`, {
    method: 'PUT',
    token,
    raw: bytes,
    headers: { 'content-type': type },
  })
  expect(put.status, put.text).toBeLessThan(300)
  return hash
}
const shows = (hash: string) => `![](https://orden.so/i/${hash}.png)\n`
async function note(path: string, content: string, into = space, token = owner): Promise<string> {
  const made = await call(env, `/v1/spaces/${into}/notes`, { token, body: { path, content } })
  expect(made.status, made.text).toBe(201)
  return made.json.note.id
}
async function write(token: string, id: string, content: string): Promise<void> {
  const read = await call(env, `/v1/notes/${id}`, { token })
  const put = await call(env, `/v1/notes/${id}`, {
    method: 'PUT',
    token,
    body: { content, baseVersion: read.json.note.version },
  })
  expect(put.status, put.text).toBe(200)
}
const fetched = (hash: string, token?: string) => call(env, `/i/${hash}.png`, token ? { token } : {})
const sees = async (hash: string, token?: string) => (await fetched(hash, token)).status === 200
let noteId: string
beforeEach(async () => {
  env = testEnv()
  owner = await signIn(env, OWNER)
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Plans' } })).json.space.id
  other = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Diary' } })).json.space.id
  shown = await picture(owner, space)
  elsewhere = await picture(owner, other)
  noteId = await note('Trip.md', `# Trip\n\n${shows(shown)}`)
  await note('Secret.md', shows(elsewhere), other)
  const link = await call<ShareView>(env, `/v1/spaces/${space}/share/link?item=${noteId}`, {
    method: 'PUT',
    token: owner,
    body: { role: 'read', mode: 'open' },
  })
  const key = /\/join\/([a-f0-9]+)/.exec(link.json.link?.url ?? '')?.[1] ?? ''
  tokens = {
    friend: await joined(env, owner, space, FRIEND, 'write', { item: noteId }),
    reader: await joined(env, owner, space, READER, 'read', { item: noteId }),
    member: await joined(env, owner, space, MEMBER, 'read'),
    writer: await joined(env, owner, space, WRITER, 'write'),
    guest: (await call(env, `/v1/join/${key}`, { method: 'POST', body: { name: 'Ada' } })).json.token,
    stranger: await signIn(env, 'stranger@example.com'),
  }
  mine = await picture(tokens.friend, space)
})
afterEach(() => env.close())
const publish = (id: string, method: 'PUT' | 'DELETE' = 'PUT') =>
  call(env, `/v1/spaces/${space}/publish/${id}`, { method, token: owner, ...(method === 'PUT' ? { body: {} } : {}) })
async function connector(token: string): Promise<string> {
  return (await call(env, '/v1/mcp/token', { token, body: { readOnly: true } })).json.token
}
async function looked(key: string, hash: string) {
  const answer = await call<{ result: { content: { type: string; data?: string; text?: string }[] } }>(env, '/mcp', {
    token: key,
    body: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'read_picture', arguments: { address: `https://orden.so/i/${hash}.png` } },
    },
  })
  return answer.json.result.content[0]
}
describe('a picture must be refused', () => {
  test('without a sign-in, though a note shows it', async () => {
    expect(await sees(shown)).toBe(false)
    expect((await fetched(shown)).status).toBe(404)
  })
  test('to someone signed in who holds nothing of the space', async () => {
    expect(await sees(shown, tokens.stranger)).toBe(false)
  })
  test('from another space of the owner, to a member of this one', async () => {
    expect(await sees(elsewhere, tokens.member)).toBe(false)
    expect(await sees(elsewhere, tokens.friend)).toBe(false)
    expect(await sees(elsewhere, tokens.guest)).toBe(false)
  })
  test('once the share is taken back', async () => {
    expect(await sees(shown, tokens.friend)).toBe(true)
    await call(env, `/v1/spaces/${space}/share/members/${FRIEND}?item=${noteId}`, { method: 'DELETE', token: owner })
    expect(await sees(shown, tokens.friend)).toBe(false)
  })
  test('to a recipient who writes the hash of another picture into the note they hold', async () => {
    await write(tokens.friend, noteId, `# Trip\n\n${shows(shown)}${shows(elsewhere)}`)
    expect(await sees(elsewhere, tokens.friend)).toBe(false)
    expect(await sees(elsewhere, tokens.reader)).toBe(false)
    expect(await sees(elsewhere, tokens.guest)).toBe(false)
  })
  test('to everyone, when a recipient writes such a hash into a published note', async () => {
    expect((await publish(noteId)).status).toBe(200)
    await write(tokens.friend, noteId, `# Trip\n\n${shows(shown)}${shows(elsewhere)}`)
    expect(await sees(elsewhere)).toBe(false)
    expect(await sees(shown)).toBe(true)
  })
  test('without a sign-in once the note is no longer published', async () => {
    await publish(noteId)
    expect(await sees(shown)).toBe(true)
    await publish(noteId, 'DELETE')
    expect(await sees(shown)).toBe(false)
    expect(await sees(shown, tokens.member)).toBe(true)
  })
  test('once the only note showing it no longer does', async () => {
    await write(owner, noteId, '# Trip\n')
    expect(await sees(shown, tokens.member)).toBe(false)
    expect(await sees(shown, tokens.friend)).toBe(false)
  })
  test('to the recipients of a note, when it is another recipient’s own picture', async () => {
    await write(tokens.friend, noteId, `# Trip\n\n${shows(shown)}${shows(mine)}`)
    expect(await sees(mine, tokens.reader)).toBe(false)
    expect(await sees(mine, tokens.guest)).toBe(false)
  })
  test('to a writer of the whole space who writes the hash of a picture from another space of the owner', async () => {
    await note('Planted.md', shows(elsewhere), space, tokens.writer)
    expect(await sees(elsewhere, tokens.writer)).toBe(false)
    expect(await sees(elsewhere, tokens.member)).toBe(false)
    expect(await sees(elsewhere, tokens.friend)).toBe(false)
    expect(await sees(elsewhere, owner)).toBe(true)
  })
  test('through the AI connector of someone who holds nothing', async () => {
    const seen = await looked(await connector(tokens.stranger), shown)
    expect(seen?.type).toBe('text')
  })
})
describe('a picture must be let through', () => {
  test('to the one who put it in, kept privately', async () => {
    const answer = await fetched(shown, owner)
    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toMatch(/^private/)
    expect(answer.headers.get('vary')).toMatch(/authorization/i)
    expect(answer.headers.get('content-type')).toBe('image/png')
  })
  test('to a member of the whole space', async () => {
    expect(await sees(shown, tokens.member)).toBe(true)
  })
  test('to the recipients of the note that shows it', async () => {
    expect(await sees(shown, tokens.friend)).toBe(true)
    expect(await sees(shown, tokens.reader)).toBe(true)
    expect(await sees(shown, tokens.guest)).toBe(true)
  })
  test('to them still after a recipient edits the note', async () => {
    await write(tokens.friend, noteId, `# Trip, day two\n\n${shows(shown)}`)
    expect(await sees(shown, tokens.reader)).toBe(true)
  })
  test('to anyone, on a published note, and kept in public', async () => {
    await publish(noteId)
    const answer = await fetched(shown)
    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toMatch(/^public/)
  })
  test('to anyone, on a published canvas', async () => {
    const card = await picture(owner, space)
    const board = await note(
      'Board.canvas',
      JSON.stringify({ nodes: [{ id: 'a', type: 'file', file: `https://orden.so/i/${card}.png` }], edges: [] }),
    )
    expect(await sees(card)).toBe(false)
    await publish(board)
    expect(await sees(card)).toBe(true)
  })
  test('to anyone signed in, when it is somebody’s face', async () => {
    const small = await picture(owner, undefined, 'image/webp')
    const large = await picture(owner, undefined, 'image/webp')
    await call(env, '/v2/me/avatar', { method: 'PUT', token: owner, body: { s: small, l: large } })
    expect(await sees(small, tokens.stranger)).toBe(true)
    expect(await sees(large, tokens.guest)).toBe(true)
    expect(await sees(small)).toBe(false)
  })
  test('to the owner, when it is a recipient’s own picture in the note', async () => {
    await write(tokens.friend, noteId, `# Trip\n\n${shows(shown)}${shows(mine)}`)
    expect(await sees(mine, owner)).toBe(true)
    expect(await sees(mine, tokens.member)).toBe(true)
  })
  test('through the AI connector of someone who may see it', async () => {
    const seen = await looked(await connector(tokens.member), shown)
    expect(seen?.type).toBe('image')
    expect(seen?.data).toBe(btoa(String.fromCharCode(...(kept.get(shown) ?? []))))
  })
  test('to the members, once its owner puts that picture into this space too', async () => {
    await note('Planted.md', shows(elsewhere), space, tokens.writer)
    expect(await sees(elsewhere, tokens.member)).toBe(false)
    const again = await call(env, `/v1/blobs/${elsewhere}?space=${space}`, {
      method: 'PUT',
      token: owner,
      raw: kept.get(elsewhere) ?? new Uint8Array(),
      headers: { 'content-type': 'image/png' },
    })
    expect(again.status).toBeLessThan(300)
    expect(await sees(elsewhere, tokens.member)).toBe(true)
    expect(await sees(elsewhere, tokens.writer)).toBe(true)
  })
  test('to the owner, when a recipient on an older app writes its own picture into the note it holds', async () => {
    const theirs = await picture(tokens.friend)
    expect(await sees(theirs, owner)).toBe(false)
    await write(tokens.friend, noteId, `# Trip\n\n${shows(shown)}${shows(theirs)}`)
    expect(await sees(theirs, owner)).toBe(true)
    expect(await sees(theirs, tokens.member)).toBe(true)
  })
  test('to an app token of someone who may see it', async () => {
    expect(await sees(shown, await connector(tokens.member))).toBe(true)
  })
})
describe('a picture an older app put up without naming a space', () => {
  let rooms: ReturnType<typeof live>
  let shared: string
  let member: string
  let writer: string
  beforeEach(async () => {
    rooms = live(env)
    shared = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Shared' } })).json.space.id
    await call(env, `/v2/spaces/${shared}/prepare`, { token: owner, method: 'POST' })
    member = await joined(env, owner, shared, 'member2@example.com', 'read')
    writer = await joined(env, owner, shared, 'writer2@example.com', 'write')
  })
  test('must be let through to the members once its uploader writes it into a note there, through the room', async () => {
    const old = await picture(owner)
    const id = await note('Old.md', '# Old\n', shared)
    expect(await sees(old, member)).toBe(false)
    await write(owner, id, `# Old\n\n${shows(old)}`)
    await rooms.settle()
    expect(await sees(old, member)).toBe(true)
  })
  test('must be let through to the members once its uploader makes a note there with it', async () => {
    const old = await picture(owner)
    await note('New.md', shows(old), shared)
    expect(await sees(old, member)).toBe(true)
    expect(await sees(old, writer)).toBe(true)
  })
  test('must be refused when somebody else writes its hash into a note there, through the room', async () => {
    const old = await picture(owner)
    const id = await note('Theirs.md', '# Theirs\n', shared, writer)
    await write(writer, id, `# Theirs\n\n${shows(old)}`)
    await rooms.settle()
    expect(await sees(old, member)).toBe(false)
    expect(await sees(old, writer)).toBe(false)
  })
  test('must be refused when somebody else names the uploader in the room’s own headers', async () => {
    const old = await picture(owner)
    const uploader = (env.db.prepare('select user_id from spaces where id = ?').get(shared) as { user_id: string })
      .user_id
    const forged = { 'x-orden-pusher': uploader, 'x-orden-who': uploader, 'x-orden-item': 'no' }
    const id = await note('Forged.md', '# Forged\n', shared, writer)
    const read = await call(env, `/v1/notes/${id}`, { token: writer })
    const put = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token: writer,
      headers: forged,
      body: { content: `# Forged\n\n${shows(old)}`, baseVersion: read.json.note.version },
    })
    expect(put.status, put.text).toBe(200)
    await rooms.settle()
    expect(await sees(old, member)).toBe(false)
    expect(await sees(old, writer)).toBe(false)
    expect(env.db.prepare('select count(*) as n from space_blobs where hash = ?').get(old)).toEqual({ n: 0 })
  })
  test('must be refused when somebody else makes a note there with its hash', async () => {
    const old = await picture(owner)
    await note('Planted.md', shows(old), shared, writer)
    expect(await sees(old, member)).toBe(false)
    expect(await sees(old, writer)).toBe(false)
    expect(await sees(old, owner)).toBe(true)
  })
})
