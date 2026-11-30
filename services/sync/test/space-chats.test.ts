import { chatListOf, eventsPageOf } from '@orden/chats/wire'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { reachAs, reaching } from '../src/sync-server-chats/src/chats/reach'
import { chatLogs, open } from './chat-fakes'
import { call, invitation, joined, signIn, testEnv, type TestEnv } from './harness'
import { hubs } from './hub-fakes'

const OFF = 'chats are off in this space'
const ONLY = 'only the owner or an admin can do that'
let env: TestEnv
let logs: ReturnType<typeof chatLogs>
let running: ReturnType<typeof hubs>
let owner: string
let admin: string
let writer: string
let space: string
async function asAdmin(email: string): Promise<string> {
  const link = await invitation(env, owner, space, email, 'write')
  await call(env, `/v1/spaces/${space}/share/members/${email}`, {
    method: 'PATCH',
    token: owner,
    body: { role: 'admin' },
  })
  const signed = await signIn(env, email)
  await call(env, `/v1/join/${link}`, { method: 'POST', token: signed })
  return signed
}
const idOf = async (token: string): Promise<string> => (await call(env, '/v1/me', { token })).json.user.id
const flagFor = async (token: string, id = space): Promise<unknown> =>
  (await call(env, '/v1/spaces', { token })).json.spaces.find((one: { id: string }) => one.id === id)?.chats
const turn = (token: string, on: unknown, id = space) =>
  call<{ chats: boolean; error: string }>(env, `/v2/chats/spaces/${id}`, { method: 'PUT', token, body: { on } })
const make = (token: string, id = space) =>
  call<{ chat: string; error: string }>(env, '/v2/chats', { token, body: { space: id } })
async function listed(token: string): Promise<string[]> {
  const read = chatListOf((await call(env, '/v2/chats', { token })).json)
  if (!read) throw new Error('not a chat list')
  return read.chats.map((one) => one.id)
}
async function bodies(token: string, chat: string): Promise<string[]> {
  const page = eventsPageOf((await call(env, `/v2/chats/${chat}/events`, { token })).json)
  return (page?.events ?? []).flatMap((one) => ('body' in one && typeof one.body === 'string' ? [one.body] : []))
}
let counter = 0
const post = (token: string, chat: string, body: string) => {
  const at = String(++counter).padStart(8, '0')
  return call(env, `/v2/chats/${chat}/events`, {
    token,
    body: { events: [{ kind: 'post', id: `ev${at}`, message: `msg${at}`, body }] },
  })
}
beforeEach(async () => {
  env = testEnv()
  logs = chatLogs(env)
  env.CHATS = logs.CHATS
  running = hubs(env)
  env.HUB = running.HUB
  owner = await signIn(env, 'owner@example.com')
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Thesis' } })).json.space.id
  admin = await asAdmin('admin@example.com')
  writer = await joined(env, owner, space, 'writer@example.com', 'write')
})
afterEach(() => env.close())
describe('chats, a setting of each space', () => {
  test('are off in a new space, for its owner and members alike, and no chat is made there', async () => {
    expect(await flagFor(owner)).toBe(false)
    expect(await flagFor(writer)).toBe(false)
    const refused = await make(owner)
    expect(refused.status).toBe(403)
    expect(refused.json.error).toBe(OFF)
    expect(await listed(owner)).toEqual([])
  })
  test('are turned on and off by the owner or an admin only, and every member sees the flag', async () => {
    const tried = await turn(writer, true)
    expect(tried.status).toBe(403)
    expect(tried.json.error).toBe(ONLY)
    expect((await turn(await signIn(env, 'stranger@example.com'), true)).status).toBe(404)
    expect((await turn(owner, 'yes')).status).toBe(400)
    expect(await flagFor(writer)).toBe(false)
    const turned = await turn(admin, true)
    expect(turned.status).toBe(200)
    expect(turned.json.chats).toBe(true)
    expect(await flagFor(writer)).toBe(true)
    expect(await flagFor(owner)).toBe(true)
    expect((await turn(owner, false)).json.chats).toBe(false)
    expect(await flagFor(admin)).toBe(false)
  })
  test('turned off, hide every chat of the space from everyone and delete nothing; turned on, bring them back', async () => {
    await turn(owner, true)
    const chat = (await make(writer)).json.chat
    expect((await post(writer, chat, 'hello')).status).toBe(200)
    expect(await listed(owner)).toEqual([chat])
    const everybody = (await Promise.all([owner, admin, writer].map(idOf))).sort()
    running.asked.length = 0
    expect((await turn(owner, false)).status).toBe(200)
    const told = running.asked.filter((one) => one.ask === 'chats')
    expect(told.map((one) => one.id).sort()).toEqual(everybody)
    expect(told.every((one) => one.headers.get('x-orden-space') === space)).toBe(true)
    for (const token of [owner, admin, writer]) expect(await listed(token)).toEqual([])
    expect((await call(env, `/v2/chats/${chat}/events`, { token: writer })).status).toBe(404)
    expect((await post(writer, chat, 'later')).status).toBe(404)
    expect(await reaching(env, chat)).toEqual([])
    expect(await reachAs(env, { id: everybody[0]!, guest: false }, chat)).toBeNull()
    expect(env.db.prepare('select ended_at from chats where id = ?').get(chat)).toEqual({ ended_at: null })
    expect((await turn(admin, true)).status).toBe(200)
    expect(await listed(writer)).toEqual([chat])
    expect(await bodies(writer, chat)).toEqual(['hello'])
  })
  test('turned off, close the chat sockets open in the space', async () => {
    await turn(owner, true)
    const chat = (await make(owner)).json.chat
    const id = await idOf(writer)
    const reached = await reachAs(env, { id, guest: false }, chat)
    if (!reached) throw new Error('the writer does not reach the chat')
    const socket = await open(
      logs.of(chat),
      { id, guest: false, who: `user:${id}`, role: reached.role, device: 'device-writer' },
      { chat, space },
    )
    expect(socket.closed).toBe(false)
    await turn(owner, false)
    expect(socket.closed).toBe(true)
  })
  test('take no chat moved in, and no category, while they are off', async () => {
    await turn(owner, true)
    const chat = (await make(owner)).json.chat
    const other = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Other' } })).json.space.id
    const moved = await call<{ error: string }>(env, `/v2/chats/${chat}`, {
      method: 'PATCH',
      token: owner,
      body: { space: other },
    })
    expect(moved.status).toBe(403)
    expect(moved.json.error).toBe(OFF)
    const filed = await call<{ error: string }>(env, '/v2/chats/categories', {
      token: owner,
      body: { space: other, name: 'Projects' },
    })
    expect(filed.status).toBe(403)
    expect(filed.json.error).toBe(OFF)
    expect((await turn(owner, true, other)).status).toBe(200)
    expect(
      (await call(env, `/v2/chats/${chat}`, { method: 'PATCH', token: owner, body: { space: other } })).status,
    ).toBe(200)
  })
})
