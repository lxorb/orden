import { NOW_READS } from '@orden/sync-core'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { sha256 } from '../src/sync-server/src/api'
import { chatLogs, type ChatSocket, open } from './chat-fakes'
import { call, chatsOn, joined, signIn, type TestEnv, testEnv } from './harness'
import { FakeSocket, running } from './room'

const T0 = Date.UTC(2026, 9, 7, 12)
const WRITER = 'writer@example.com'
type Place = 'note' | 'chat'
interface Stands {
  closed: number | null
  role: 'read' | 'write' | null
  row: boolean
}
const STAYS: Stands = { closed: null, role: 'write', row: true }
const away = (closed: number): Stands => ({ closed, role: null, row: false })
let env: TestEnv
let rooms: ReturnType<typeof running>
let logs: ReturnType<typeof chatLogs>
let owner: string
let writer: string
let writerId: string
let space: string
let ids: Record<Place, string>
let later: number
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  later = 0
  env = testEnv()
  rooms = running(env)
  logs = chatLogs(env)
  env.ROOMS = rooms.ROOMS
  env.CHATS = logs.CHATS
  owner = await signIn(env, 'owner@example.com')
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Plans' } })).json.space.id
  await chatsOn(env, owner, space)
  writer = await joined(env, owner, space, WRITER)
  writerId = (await call(env, '/v1/me', { token: writer })).json.user.id
  const note = await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path: 'a.md', content: 'a' } })
  const chat = await call<{ chat: string }>(env, '/v2/chats', { token: owner, body: { space } })
  ids = { note: note.json.note.id, chat: chat.json.chat }
  vi.setSystemTime(T0 + 100_000)
})
afterEach(() => vi.useRealTimers())
async function sits(place: Place, token: string, role: 'read' | 'write' = 'write') {
  const who = (await call(env, '/v1/me', { token })).json.user.id
  const login = await sha256(token)
  if (place === 'chat') {
    const person = { id: who, guest: false }
    const all = { ...person, who: `user:${who}` as const, role: token === owner ? ('owner' as const) : role }
    return await open(logs.of(ids.chat), all, { chat: ids.chat, space }, undefined, login)
  }
  const socket = new FakeSocket()
  const held = { noteId: ids.note, spaceId: space, kind: 'words' as const }
  await rooms.of(ids.note).room.enter(socket as unknown as WebSocket, held, { writes: role === 'write', who, login })
  return socket
}
type Socket = Awaited<ReturnType<typeof sits>>
async function heard(place: Place): Promise<void> {
  const headers = { 'x-orden-written': 'yes', 'x-orden-chat-ask': 'message', 'x-orden-chat': ids.chat }
  const at = place === 'note' ? rooms.of(ids.note).room : logs.of(ids.chat).log
  await at.fetch(new Request('https://object.invalid/', { headers }))
}
async function aMinuteOn(place: Place): Promise<void> {
  later += 61_000
  vi.setSystemTime(T0 + 100_000 + later)
  await heard(place)
}
async function leaves(place: Place, socket: Socket): Promise<void> {
  const held = place === 'note' ? rooms.of(ids.note) : logs.of(ids.chat)
  await ('room' in held ? held.room : held.log).webSocketClose(socket as unknown as WebSocket)
  held.state.drop(socket as FakeSocket & ChatSocket)
}
async function stands(place: Place, socket: Socket): Promise<Stands> {
  const said = socket.deserializeAttachment() as { mayWrite?: boolean; role?: 'read' | 'write' } | null
  const closed = socket.closedWith?.code ?? null
  if (closed !== null) {
    expect(said).toBeNull()
    await leaves(place, socket)
  }
  const table = place === 'note' ? 'room_sockets' : 'chat_sockets'
  return {
    closed,
    role: said && (said.role ?? (said.mayWrite ? 'write' : 'read')),
    row: env.db.prepare(`select 1 as one from ${table} where who = ?`).get(writerId) !== undefined,
  }
}
const member = (method: string, body?: object) =>
  call(env, `/v1/spaces/${space}/share/members/${WRITER}`, { method, token: owner, ...(body && { body }) })
const run = (sql: string, ...values: string[]) => void env.db.prepare(sql).run(...values)
const outUnsaid = () => run('delete from space_members where space_id = ? and email = ?', space, WRITER)
const readsUnsaid = () => run("update space_members set role = 'read' where space_id = ? and email = ?", space, WRITER)
const endedUnsaid = () => run('delete from sessions where user_id = ?', writerId)
const goneUnsaid = () => run('update spaces set deleted = 1 where id = ?', space)
const goneOver = async () => await call(env, `/v1/spaces/${space}`, { method: 'DELETE', token: owner })
const elsewhere = async () => await call(env, '/v1/sessions', { method: 'DELETE', token: await signIn(env, WRITER) })
async function unanswered(sql: RegExp, work: () => Promise<unknown>): Promise<void> {
  const prepare = env.DB.prepare.bind(env.DB)
  env.DB.prepare = (text) => {
    if (sql.test(text)) throw new Error('the database is away')
    return prepare(text)
  }
  await work()
  env.DB.prepare = prepare
}
const SIGN_INS = /select value as login/
const ACCESS = /from me\b[\s\S]*from reached/
const READS: Stands = { closed: null, role: 'read', row: true }
const untold = (does: () => void) => async (place: Place) => {
  await heard(place)
  does()
  await aMinuteOn(place)
}
const CASES: readonly [name: string, does: (place: Place) => Promise<unknown>, note: Stands, chat: Stands][] = [
  ['made a reader, and told so', () => member('PATCH', { role: 'read' }), away(NOW_READS), READS],
  ['made a reader, and nobody said so for a minute', untold(readsUnsaid), away(NOW_READS), READS],
  ['told the same role again', () => member('PATCH', { role: 'write' }), STAYS, STAYS],
  ['taken out, and told so', () => member('DELETE'), away(1008), away(1008)],
  ['taken out, and nobody said so for a minute', untold(outUnsaid), away(1008), away(1008)],
  ['signed out from another device', elsewhere, away(4401), away(4401)],
  ['signed out, and nobody said so for a minute', untold(endedUnsaid), away(4401), away(4401)],
  ['in a space its owner deletes', goneOver, away(1008), away(1008)],
  ['in a space that is gone, and nobody said so for a minute', untold(goneUnsaid), away(1008), STAYS],
  [
    'taken out while who is signed in cannot be asked',
    (place) => unanswered(SIGN_INS, () => untold(outUnsaid)(place)),
    STAYS,
    STAYS,
  ],
  [
    'taken out while the access cannot be asked',
    (place) => unanswered(ACCESS, () => untold(outUnsaid)(place)),
    STAYS,
    STAYS,
  ],
  [
    'told they are out while the access cannot be asked',
    () => unanswered(ACCESS, () => member('DELETE')),
    away(1008),
    away(1008),
  ],
]
for (const place of ['note', 'chat'] as const) {
  test.each(CASES)(`somebody in a ${place} is %s`, async (name, does, note, chat) => {
    const theirs = await sits(place, writer)
    const mine = await sits(place, owner)
    expect(await stands(place, theirs)).toEqual(STAYS)
    await does(place)
    const everybody = name.startsWith('in a space') ? theirs.closedWith?.code : undefined
    expect(mine.closedWith?.code).toBe(everybody)
    expect(await stands(place, theirs)).toEqual(place === 'note' ? note : chat)
  })
  test(`somebody in a ${place} is asked after once a minute, not more often`, async () => {
    const theirs = await sits(place, writer)
    await heard(place)
    outUnsaid()
    await heard(place)
    expect(await stands(place, theirs)).toEqual(STAYS)
    await aMinuteOn(place)
    expect(await stands(place, theirs)).toEqual(away(1008))
  })
  test(`somebody in a ${place} on two devices is written down until the last one leaves`, async () => {
    const one = await sits(place, writer)
    const kept = await signIn(env, WRITER)
    const other = await sits(place, kept)
    await call(env, '/v1/sessions', { method: 'DELETE', token: kept })
    expect(await stands(place, one)).toEqual({ ...away(4401), row: true })
    expect(await stands(place, other)).toEqual(STAYS)
    await leaves(place, other)
    expect((await stands(place, one)).row).toBe(false)
  })
}
const WHILE_IN: readonly [name: string, does: () => void, note: Stands, chat: Stands][] = [
  ['taken out', outUnsaid, away(1008), away(1008)],
  ['signed out', endedUnsaid, away(4401), away(4401)],
  ['made a reader', readsUnsaid, away(NOW_READS), READS],
]
for (const place of ['note', 'chat'] as const) {
  test.each(WHILE_IN)(
    `somebody %s while they come into a ${place} is asked about once they are in`,
    async (_, does, note, chat) => {
      env.justBefore(new RegExp(`insert into ${place === 'note' ? 'room' : 'chat'}_sockets`), does)
      expect(await stands(place, await sits(place, writer))).toEqual(place === 'note' ? note : chat)
    },
  )
}
test('a reader who may write again has their note opened anew, and keeps their chat', async () => {
  await member('PATCH', { role: 'read' })
  const [note, chat] = [await sits('note', writer, 'read'), await sits('chat', writer)]
  await member('PATCH', { role: 'write' })
  expect(note.closedWith?.code).toBe(NOW_READS)
  expect(await stands('chat', chat)).toEqual(STAYS)
})
