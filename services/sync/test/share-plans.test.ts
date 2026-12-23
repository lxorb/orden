import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { chatText } from '@orden/chats'
import { subprotocol } from '@orden/rooms'
import { type PullResponse } from '@orden/sync-core'
import * as Y from 'yjs'
import { chatLogs } from './chat-fakes'
import { call, chatsOn, joined, signIn, testEnv, type TestEnv } from './harness'
import { hubs } from './hub-fakes'
import { doorway } from './room'
import { framed, live } from './sync2'

const TABLES = [
  'notes',
  'chats',
  'spaces',
  'users',
  'space_members',
  'guest_members',
  'space_links',
  'once_shared',
  'room_sockets',
  'chat_sockets',
  'term_sessions',
]
const OURS = /under_root|held_share|once_shared|room_sockets|chat_sockets/
let env: TestEnv
let owner: string
let friend: string
let space: string
let root: string
let placed: string[]
let chat: string
let seen: string[]
function scansOf(sql: string): string[] {
  const plan = env.db.prepare(`explain query plan ${sql}`).all() as { detail: string }[]
  return plan.flatMap(({ detail }) => {
    const scanned = /^SCAN (\w+)/.exec(detail)?.[1]
    if (!scanned) return []
    const table = TABLES.includes(scanned) || new RegExp(`\\b(${TABLES.join('|')})\\s+(as\\s+)?${scanned}\\b`).test(sql)
    return table ? [detail] : []
  })
}
beforeEach(async () => {
  env = testEnv()
  env.CHATS = chatLogs(env).CHATS
  env.HUB = hubs(env).HUB
  owner = await signIn(env, 'owner@example.com')
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Big' } })).json.space.id
  await chatsOn(env, owner, space)
  const make = async (path: string, content = 'x') =>
    (await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path, content } })).json.note.id
  root = await make('F0/F0.md')
  placed = [await make('F0/a.md'), await make('F0/G/G.md'), await make('F0/G/b.md')]
  const add = env.db.prepare(
    `insert into notes (id, space_id, path, seq, updated_at, deleted, size, hash, kind)
     values (?, ?, ?, ?, 1, ?, 1, 'h', 'note')`,
  )
  env.db.exec('begin')
  for (let at = 0; at < 5000; at++) {
    add.run(`n${at}`, space, `F${at % 50}/G${at % 20}/H${at % 7}/n${at}.md`, at + 100, at % 13 === 0 ? 1 : 0)
  }
  env.db.exec('commit')
  friend = await joined(env, owner, space, 'friend@example.com', 'write', { item: root })
  await joined(env, owner, space, 'sub@example.com', 'read', { item: placed[1] ?? '' })
  chat = (await call<{ chat: string }>(env, '/v2/chats', { token: owner, body: { space } })).json.chat
  await make('F0/talk.chat', chatText({ v: 1, chat }))
  seen = []
  const db = env.DB as unknown as { prepare: (sql: string) => unknown }
  const prepare = db.prepare.bind(db)
  db.prepare = (sql: string) => {
    seen.push(sql)
    return prepare(sql)
  }
})
afterEach(() => env.close())
async function moved(id: string, path: string) {
  live(env)
  const read = await call(env, `/v1/notes/${id}`, { token: owner })
  const done = await call(env, `/v1/notes/${id}`, {
    method: 'PUT',
    token: owner,
    body: { path, content: read.json.content, baseVersion: read.json.note.version },
  })
  expect(done.status).toBe(200)
}
async function mcp(name: string, args: Record<string, unknown>) {
  const key = (await call(env, '/v1/mcp/token', { token: owner, body: { readOnly: true } })).json.token
  await call(env, '/mcp', {
    token: key,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  })
}
const STEPS: [string, () => Promise<unknown>][] = [
  ['the share sheet', () => call(env, `/v1/spaces/${space}/share?item=${placed[1]}`, { token: owner })],
  ['the shared tree', () => call(env, `/v1/shared/${root}/tree`, { token: friend })],
  ['the chat list', () => call(env, '/v2/chats', { token: friend })],
  ['the chat members', () => call(env, `/v2/chats/${chat}/members`, { token: friend })],
  ['a v1 read', () => call(env, `/v1/notes/${placed[2]}`, { token: friend })],
  [
    'a v2 pull',
    () =>
      framed<PullResponse>(env, '/v2/docs/pull', friend, {
        docs: [{ id: placed[2] ?? '', epoch: 1, sv: Y.encodeStateVector(new Y.Doc()) }],
      }),
  ],
  [
    'the room door',
    async () => {
      env.ROOMS = doorway().ROOMS
      await call(env, `/rooms/${placed[2]}`, {
        headers: { upgrade: 'websocket', 'sec-websocket-protocol': subprotocol(friend) },
      })
    },
  ],
  ['the connector read', () => mcp('read_note', { space: 'Big', path: 'F0/a.md' })],
  ['the connector search', () => mcp('search_notes', { query: 'x' })],
  ['a move out of the tree', () => moved(placed[0] ?? '', 'Out/a.md')],
  ['a renamed folder note', () => moved(root, 'F0/Intro.md')],
  ['a delete', () => call(env, `/v1/notes/${placed[2]}`, { method: 'DELETE', token: owner })],
  [
    'a revoke',
    () =>
      call(env, `/v1/spaces/${space}/share/members/friend@example.com?item=${root}`, {
        method: 'DELETE',
        token: owner,
      }),
  ],
]
describe('every query that checks a share against a note', () => {
  for (const [what, go] of STEPS) {
    test(`reads ${what} through indexes, not by scanning a table`, async () => {
      await go()
      const ours = [...new Set(seen.filter((sql) => OURS.test(sql)))]
      expect(ours.length).toBeGreaterThan(0)
      for (const sql of ours) expect(scansOf(sql), sql).toEqual([])
    })
  }
  test('and the check itself catches a scan', () => {
    expect(scansOf('select id from notes where path like ?')).toEqual(['SCAN notes'])
    expect(scansOf('select n.id from notes n where n.path = ?')).toEqual(['SCAN n'])
  })
})
