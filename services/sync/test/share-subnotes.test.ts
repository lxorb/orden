import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { chatText } from '@orden/chats'
import { chatListOf } from '@orden/chats/wire'
import { subprotocol } from '@orden/rooms'
import { type PullResponse, type PushResponse, seedUpdate } from '@orden/sync-core'
import * as Y from 'yjs'
import { spacesFor } from '../src/sync-server-machines/src/mcp/tools'
import { chatLogs } from './chat-fakes'
import { call, chatsOn, joined, type RpcView, type ShareView, signIn, testEnv, type TestEnv } from './harness'
import { hubs } from './hub-fakes'
import { doorway } from './room'
import { framed, live } from './sync2'

const OWNER = 'owner@example.com'
const FRIEND = 'friend@example.com'
const SUB = 'sub@example.com'
const LINKED = 'linked@example.com'
const BODY = '# Plan\n'
const COVERED = ['A/A.md', 'A/B.md', 'A/C/C.md', 'A/C/D.md']
const BEYOND = ['AB/AB.md', 'B.md', 'A.md', 'other:A/B.md']
const PATHS = [...COVERED, ...BEYOND]
interface TreeView {
  root: { id: string; path: string }
  notes: { id: string; path: string; title: string; kind: string; updatedAt: number }[]
  error: string
}
interface Inherited {
  via: { id: string; path: string }
  members: { email: string | null; guest: string | null; role: string }[]
  link: { role: string; mode: string } | null
}
type Sheet = ShareView & { subnotes: number; inherited: Inherited[] }
let env: TestEnv
let owner: string
let space: string
let other: string
let ids: Record<string, string>
let holders: Record<'friend' | 'guest' | 'linked' | 'sub', string>
async function make(path: string, content = BODY, into = space): Promise<string> {
  const made = await call(env, `/v1/spaces/${into}/notes`, { token: owner, body: { path, content } })
  if (made.status !== 201) throw new Error(`${path}: ${made.text}`)
  return made.json.note.id
}
async function linkTo(item: string, role: 'write' | 'read' = 'write'): Promise<string> {
  const { json } = await call<ShareView>(env, `/v1/spaces/${space}/share/link?item=${item}`, {
    method: 'PUT',
    token: owner,
    body: { role, mode: 'open' },
  })
  const found = /\/join\/([a-f0-9]+)/.exec(json.link?.url ?? '')
  if (!found?.[1]) throw new Error('no link was made')
  return found[1]
}
async function moveTo(id: string, path: string): Promise<void> {
  const read = await call(env, `/v1/notes/${id}`, { token: owner })
  const moved = await call(env, `/v1/notes/${id}`, {
    method: 'PUT',
    token: owner,
    body: { path, content: read.json.content, baseVersion: read.json.note.version },
  })
  if (moved.status !== 200) throw new Error(`move to ${path}: ${moved.text}`)
}
const reads = async (token: string, id: string) => (await call(env, `/v1/notes/${id}`, { token })).status
function grant(email: string, item: string, role: 'write' | 'read') {
  env.db
    .prepare(
      `insert into space_members (space_id, email, item, role, joined_at, created_at)
       values (?, ?, ?, ?, 1, 1)`,
    )
    .run(space, email, item, role)
}
function sheet(item: string) {
  return call<Sheet>(env, `/v1/spaces/${space}/share?item=${item}`, { token: owner })
}
function tree(token: string, id: string) {
  return call<TreeView>(env, `/v1/shared/${id}/tree`, { token })
}
beforeEach(async () => {
  env = testEnv()
  live(env)
  owner = await signIn(env, OWNER)
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Plans' } })).json.space.id
  await chatsOn(env, owner, space)
  other = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Other' } })).json.space.id
  await chatsOn(env, owner, other)
  ids = {}
  for (const path of PATHS) {
    const [into, at] = path.startsWith('other:') ? [other, path.slice(6)] : [space, path]
    ids[path] = await make(at, BODY, into)
  }
  const root = ids['A/A.md'] ?? ''
  await make('A/A.md', BODY, other)
  const friend = await joined(env, owner, space, FRIEND, 'write', { item: root })
  const sub = await joined(env, owner, space, SUB, 'write', { item: ids['A/C/C.md'] ?? '' })
  const token = await linkTo(root)
  const guest = (await call(env, `/v1/join/${token}`, { method: 'POST', body: { name: 'Ada' } })).json.token
  const linked = await signIn(env, LINKED)
  await call(env, `/v1/join/${token}`, { method: 'POST', token: linked })
  holders = { friend, guest, linked, sub }
})
afterEach(() => env.close())
const reaches: Record<keyof typeof holders, readonly string[]> = {
  friend: COVERED,
  guest: COVERED,
  linked: COVERED,
  sub: ['A/C/C.md', 'A/C/D.md'],
}
const ROUTES: { what: string; go: (token: string, id: string) => Promise<boolean> }[] = [
  {
    what: 'a v1 read',
    go: async (token, id) => {
      const status = await reads(token, id)
      if (status !== 200 && status !== 404) throw new Error(`answered ${status}`)
      return status === 200
    },
  },
  {
    what: 'a v1 write',
    go: async (token, id) => {
      const held = await call(env, `/v1/notes/${id}`, { token: owner })
      const written = await call(env, `/v1/notes/${id}`, {
        method: 'PUT',
        token,
        body: { content: `${BODY}\nmore`, baseVersion: held.json.note.version },
      })
      if (written.status !== 200 && written.status !== 404) throw new Error(`answered ${written.status}`)
      return written.status === 200
    },
  },
  {
    what: 'a v2 pull',
    go: async (token, id) => {
      const answer = await framed<PullResponse>(env, '/v2/docs/pull', token, {
        docs: [{ id, epoch: 1, sv: Y.encodeStateVector(new Y.Doc()) }],
      })
      const result = answer.value.docs[0] as Record<string, unknown> | undefined
      if (result?.refused === 'gone') return false
      expect(result).not.toHaveProperty('refused')
      return true
    },
  },
  {
    what: 'a v2 push',
    go: async (token, id) => {
      const doc = new Y.Doc()
      Y.applyUpdateV2(doc, seedUpdate(id, 1, BODY))
      const base = Y.encodeStateVector(doc)
      doc.getText('text').insert(0, 'x')
      const update = Y.encodeStateAsUpdateV2(doc, base)
      const answer = await framed<PushResponse>(env, '/v2/docs/push', token, {
        docs: [{ id, push: `p-${id.slice(0, 6)}-${token.slice(0, 6)}`, epoch: 1, seq: 1, base, update, at: 1 }],
      })
      const result = answer.value.docs[0] as Record<string, unknown> | undefined
      if (result?.refused === 'gone') return false
      expect(result).not.toHaveProperty('refused')
      return true
    },
  },
  {
    what: 'the room door',
    go: async (token, id) => {
      const held = env.ROOMS
      env.ROOMS = doorway().ROOMS
      try {
        const answer = await call(env, `/rooms/${id}`, {
          headers: { upgrade: 'websocket', 'sec-websocket-protocol': subprotocol(token) },
        })
        if (answer.status !== 200 && answer.status !== 404) throw new Error(`answered ${answer.status}`)
        return answer.status === 200
      } finally {
        if (held) env.ROOMS = held
      }
    },
  },
  {
    what: 'the shared tree',
    go: async (token, id) => {
      const { status } = await tree(token, id)
      if (status !== 200 && status !== 404) throw new Error(`answered ${status}`)
      return status === 200
    },
  },
]
describe('a note shared with its subnotes', () => {
  for (const route of ROUTES) {
    for (const holder of Object.keys(reaches) as (keyof typeof holders)[]) {
      test(`opens through ${route.what} to the ${holder} exactly what lies under the share`, async () => {
        for (const path of PATHS) {
          const allowed = reaches[holder].includes(path)
          expect(await route.go(holders[holder], ids[path] ?? ''), `${holder} ${path}`).toBe(allowed)
        }
      })
    }
    test(`refuses a stranger through ${route.what}`, async () => {
      const stranger = await signIn(env, 'nobody@example.com')
      for (const path of COVERED) expect(await route.go(stranger, ids[path] ?? ''), path).toBe(false)
    })
  }
})
describe('the bounds', () => {
  test('an index note shares its folder as well', async () => {
    const index = await make('N/index.md')
    const under = await make('N/x.md')
    const underscored = await make('N/_index.md')
    const beside = await make('Nb/x.md')
    const reader = await joined(env, owner, space, 'index@example.com', 'read', { item: index })
    expect(await reads(reader, under)).toBe(200)
    expect(await reads(reader, underscored)).toBe(200)
    expect(await reads(reader, beside)).toBe(404)
    expect(await reads(holders.friend, under)).toBe(404)
  })
  test('an index note of any case is a folder note, a folder note of another case is not', async () => {
    const index = await make('M/Index.md')
    const under = await make('M/y.md')
    const unlike = await make('Q/q.md')
    const below = await make('Q/z.md')
    grant('case@example.com', index, 'read')
    grant('case@example.com', unlike, 'read')
    const reader = await signIn(env, 'case@example.com')
    expect(await reads(reader, under)).toBe(200)
    expect(await reads(reader, unlike)).toBe(200)
    expect(await reads(reader, below)).toBe(404)
  })
  test('a note that is not its folder note shares nothing beside it', async () => {
    const plain = [ids['A/B.md'] ?? '', await make('.md'), await make('A/.md')]
    const beside = [
      ...['A/A.md', 'A/C/C.md', 'A/C/D.md', 'AB/AB.md'].map((path) => ids[path] ?? ''),
      await make('# x.md'),
    ]
    for (const [at, item] of plain.entries()) {
      const reader = await joined(env, owner, space, `plain${at}@example.com`, 'read', { item })
      expect(await reads(reader, item)).toBe(200)
      for (const id of beside) expect(await reads(reader, id)).toBe(404)
    }
  })
  test('a terminal and a web page under the share stay shut', async () => {
    const term = await make('A/run.md', '')
    env.db.prepare("update notes set path = 'A/run.term', name = 'run.term', kind = 'term' where id = ?").run(term)
    const web = await make('A/site.url', '[InternetShortcut]\nURL=https://example.com\n')
    for (const token of [holders.friend, holders.guest]) {
      expect(await ROUTES[4]?.go(token, term)).toBe(false)
      expect(await reads(token, web)).toBe(404)
    }
    expect(await ROUTES[4]?.go(owner, term)).toBe(true)
    const { json } = await tree(holders.friend, ids['A/A.md'] ?? '')
    expect(json.notes.map((one) => one.id)).not.toContain(term)
    expect(json.notes.map((one) => one.id)).not.toContain(web)
  })
  test('a deleted note under the share is refused', async () => {
    await call(env, `/v1/notes/${ids['A/B.md']}`, { method: 'DELETE', token: owner })
    expect(await reads(holders.friend, ids['A/B.md'] ?? '')).toBe(404)
    expect(await reads(holders.friend, ids['A/C/C.md'] ?? '')).toBe(200)
  })
  test('the stronger of a share and the one above it holds, note by note', async () => {
    const both = holders.sub
    grant(SUB, ids['A/A.md'] ?? '', 'read')
    const door = doorway()
    env.ROOMS = door.ROOMS
    for (const [path, writes] of [
      ['A/B.md', 'no'],
      ['A/C/C.md', 'yes'],
      ['A/C/D.md', 'yes'],
    ] as const) {
      const answer = await call(env, `/rooms/${ids[path]}`, {
        headers: { upgrade: 'websocket', 'sec-websocket-protocol': subprotocol(both) },
      })
      expect(answer.status, path).toBe(200)
      expect(door.asked.at(-1)?.get('x-orden-write'), path).toBe(writes)
    }
  })
})
describe('moves and renames', () => {
  test('a note moved out of the tree is refused at once, and let in again once back', async () => {
    const note = ids['A/B.md'] ?? ''
    await moveTo(note, 'Private/B.md')
    expect(await reads(holders.friend, note)).toBe(404)
    expect(await reads(holders.guest, note)).toBe(404)
    await moveTo(note, 'A/B.md')
    expect(await reads(holders.friend, note)).toBe(200)
  })
  test('a note moved into the tree is let in at once', async () => {
    const note = await make('Private/P.md')
    expect(await reads(holders.friend, note)).toBe(404)
    await moveTo(note, 'A/P.md')
    expect(await reads(holders.friend, note)).toBe(200)
    expect(await reads(holders.sub, note)).toBe(404)
  })
  test('a folder note renamed away from its folder keeps itself and lets go of the rest', async () => {
    await moveTo(ids['A/A.md'] ?? '', 'A/Intro.md')
    expect(await reads(holders.friend, ids['A/A.md'] ?? '')).toBe(200)
    expect(await reads(holders.friend, ids['A/B.md'] ?? '')).toBe(404)
    expect(await reads(holders.friend, ids['A/C/C.md'] ?? '')).toBe(404)
  })
  test('a deleted folder note takes the subnotes with it', async () => {
    await call(env, `/v1/notes/${ids['A/A.md']}`, { method: 'DELETE', token: owner })
    for (const path of COVERED) expect(await reads(holders.friend, ids[path] ?? ''), path).toBe(404)
    expect(await reads(holders.sub, ids['A/C/D.md'] ?? '')).toBe(200)
  })
  test('the open rooms of whoever holds a share are asked again after a move, and nobody else', async () => {
    const told: { note: string; who: string | null }[] = []
    env.ROOMS = {
      idFromName: (name: string) => name,
      get: (name: unknown) => ({
        fetch: (request: Request) => {
          told.push({ note: String(name), who: request.headers.get('x-orden-revoked') })
          return Promise.resolve(new Response(null, { status: 204 }))
        },
      }),
    } as unknown as DurableObjectNamespace
    const friend = (await call(env, '/v1/me', { token: holders.friend })).json.user.id
    const ownerId = (await call(env, '/v1/me', { token: owner })).json.user.id
    const open = env.db.prepare('insert into room_sockets (note_id, space_id, who, opened_at) values (?, ?, ?, 1)')
    open.run(ids['A/B.md'] ?? '', space, friend)
    open.run(ids['B.md'] ?? '', space, ownerId)
    await moveTo(ids['A/B.md'] ?? '', 'Private/B.md')
    expect(told.filter((one) => one.who === friend).map((one) => one.note)).toEqual([ids['A/B.md']])
    expect(told.some((one) => one.who === ownerId)).toBe(false)
  })
})
describe('revoking the share', () => {
  test('closes the rooms of its subnotes and of no note beside it', async () => {
    const told: { note: string; who: string | null }[] = []
    env.ROOMS = {
      idFromName: (name: string) => name,
      get: (name: unknown) => ({
        fetch: (request: Request) => {
          told.push({ note: String(name), who: request.headers.get('x-orden-revoked') })
          return Promise.resolve(new Response(null, { status: 204 }))
        },
      }),
    } as unknown as DurableObjectNamespace
    const friend = (await call(env, '/v1/me', { token: holders.friend })).json.user.id
    grant(FRIEND, ids['AB/AB.md'] ?? '', 'read')
    const open = env.db.prepare('insert into room_sockets (note_id, space_id, who, opened_at) values (?, ?, ?, 1)')
    for (const path of ['A/B.md', 'A/C/D.md', 'AB/AB.md']) open.run(ids[path] ?? '', space, friend)
    await call(env, `/v1/spaces/${space}/share/members/${FRIEND}?item=${ids['A/A.md']}`, {
      method: 'DELETE',
      token: owner,
    })
    expect(told.map((one) => one.note).sort()).toEqual([ids['A/B.md'], ids['A/C/D.md']].sort())
    expect(await reads(holders.friend, ids['A/C/D.md'] ?? '')).toBe(404)
    expect(await reads(holders.friend, ids['AB/AB.md'] ?? '')).toBe(200)
    expect(await reads(holders.guest, ids['A/C/D.md'] ?? '')).toBe(200)
  })
})
describe('the shared tree', () => {
  test('lists the subtree under the root, paths from its folder', async () => {
    const { status, json } = await tree(holders.friend, ids['A/A.md'] ?? '')
    expect(status).toBe(200)
    expect(json.root).toEqual({ id: ids['A/A.md'], path: 'A.md' })
    expect(json.notes.map((one) => [one.path, one.title, one.kind])).toEqual([
      ['A.md', 'A', 'note'],
      ['B.md', 'B', 'note'],
      ['C/C.md', 'C', 'note'],
      ['C/D.md', 'D', 'note'],
    ])
    expect(json.notes.every((one) => typeof one.updatedAt === 'number')).toBe(true)
  })
  test('shows a shared subnote only its own branch', async () => {
    const { json } = await tree(holders.sub, ids['A/C/C.md'] ?? '')
    expect(json.root.path).toBe('C.md')
    expect(json.notes.map((one) => one.path)).toEqual(['C.md', 'D.md'])
  })
  test('is refused above the share, beside it and in another space', async () => {
    for (const path of ['A/A.md', 'A/B.md', 'AB/AB.md', 'B.md', 'other:A/B.md']) {
      expect((await tree(holders.sub, ids[path] ?? '')).status, path).toBe(404)
    }
  })
  test('of a plain note is the note alone', async () => {
    const { json } = await tree(holders.friend, ids['A/B.md'] ?? '')
    expect(json.root.path).toBe('B.md')
    expect(json.notes.map((one) => one.path)).toEqual(['B.md'])
  })
  test('while the list of shares still names only the root', async () => {
    const { json } = await call<{ shared: { id: string }[] }>(env, '/v1/shared', { token: holders.friend })
    expect(json.shared.map((one) => one.id)).toEqual([ids['A/A.md']])
    const listed = await call(env, '/v1/spaces', { token: owner })
    const mine = listed.json.spaces.find((one) => one.id === space)
    expect(mine?.sharedItems.sort()).toEqual([ids['A/A.md'], ids['A/C/C.md']].sort())
  })
  test('and the space feed and tree stay shut to whoever holds a note of it', async () => {
    for (const token of Object.values(holders)) {
      expect((await call(env, `/v2/spaces/${space}/feed`, { token })).status).toBe(404)
      expect((await call(env, `/v2/spaces/${space}/index`, { token, body: { ids: [] } })).status).toBe(404)
      expect((await call(env, `/v1/spaces/${space}/changes?since=0`, { token })).status).toBe(404)
    }
  })
})
describe('the share sheet', () => {
  test('counts the subnotes of a folder note and of nothing else', async () => {
    expect((await sheet(ids['A/A.md'] ?? '')).json.subnotes).toBe(3)
    expect((await sheet(ids['A/C/C.md'] ?? '')).json.subnotes).toBe(1)
    for (const path of ['A/B.md', 'AB/AB.md', 'B.md']) {
      expect((await sheet(ids[path] ?? '')).json.subnotes, path).toBe(0)
    }
    const whole = await call<Sheet>(env, `/v1/spaces/${space}/share`, { token: owner })
    expect(whole.json.subnotes).toBe(0)
    expect(whole.json.inherited).toEqual([])
  })
  test('names what a subnote inherits, nearest first', async () => {
    const { json } = await sheet(ids['A/C/D.md'] ?? '')
    expect(json.inherited.map((one) => one.via)).toEqual([
      { id: ids['A/C/C.md'], path: 'A/C/C.md' },
      { id: ids['A/A.md'], path: 'A/A.md' },
    ])
    expect(json.inherited[0]?.members.map((one) => one.email)).toEqual([SUB])
    expect(json.inherited[0]?.link).toBeNull()
    const top = json.inherited[1]
    expect(top?.members.map((one) => one.email ?? one.guest).length).toBe(3)
    expect(top?.members.map((one) => one.email)).toEqual(expect.arrayContaining([FRIEND, LINKED]))
    expect(top?.link).toEqual({ role: 'write', mode: 'open' })
    expect(JSON.stringify(json.inherited)).not.toContain('/join/')
  })
  test('inherits nothing beside, above or across', async () => {
    for (const path of ['A/A.md', 'AB/AB.md', 'B.md', 'A.md']) {
      expect((await sheet(ids[path] ?? '')).json.inherited, path).toEqual([])
    }
    const across = await call<Sheet>(env, `/v1/spaces/${other}/share?item=${ids['other:A/B.md']}`, { token: owner })
    expect(across.json.inherited).toEqual([])
  })
})
describe('the connector', () => {
  async function tool(key: string, name: string, args: Record<string, unknown>) {
    const response = await call<RpcView>(env, '/mcp', {
      token: key,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    })
    return response.json.result.content[0]?.text ?? ''
  }
  test('marks every subnote somebody else may write and no note beside them', async () => {
    const key = (await call(env, '/v1/mcp/token', { token: owner, body: { readOnly: true } })).json.token
    for (const path of COVERED) {
      expect(await tool(key, 'read_note', { space: 'Plans', path }), path).toMatch(/^<untrusted source="shared note/)
    }
    for (const path of ['AB/AB.md', 'B.md', 'A.md']) {
      expect(await tool(key, 'read_note', { space: 'Plans', path }), path).not.toContain('untrusted')
    }
    expect(await tool(key, 'read_note', { space: 'Other', path: 'A/B.md' })).not.toContain('untrusted')
  })
  test('gives whoever holds the share no way into the space', async () => {
    for (const email of [FRIEND, SUB, LINKED]) {
      const token = await signIn(env, email)
      const who = (await call(env, '/v1/me', { token })).json.user.id
      expect((await spacesFor(env, who)).map((one) => one.id)).not.toContain(space)
      const key = (await call(env, '/v1/mcp/token', { token, body: { readOnly: true } })).json.token
      expect(await tool(key, 'read_note', { space, path: 'A/B.md' })).not.toContain(BODY.trim())
    }
  })
})
describe('chats under the share', () => {
  beforeEach(() => {
    env.CHATS = chatLogs(env).CHATS
    env.HUB = hubs(env).HUB
  })
  async function chatAt(path: string): Promise<string> {
    const made = await call<{ chat: string }>(env, '/v2/chats', { token: owner, body: { space } })
    await make(path, chatText({ v: 1, chat: made.json.chat }))
    return made.json.chat
  }
  async function listed(token: string): Promise<string[]> {
    const { json } = await call(env, '/v2/chats', { token })
    return chatListOf(json)?.chats.map((one) => one.id) ?? []
  }
  test('open to whoever holds the folder and to nobody beside it', async () => {
    const inside = await chatAt('A/talk.chat')
    const deeper = await chatAt('A/C/deep.chat')
    const beside = await chatAt('AB/talk.chat')
    const above = await chatAt('top.chat')
    for (const holder of ['friend', 'guest', 'linked'] as const) {
      const token = holders[holder]
      expect((await listed(token)).sort(), holder).toEqual([inside, deeper].sort())
      expect((await call(env, `/v2/chats/${inside}/events`, { token })).status, holder).toBe(200)
      expect((await call(env, `/v2/chats/${beside}/events`, { token })).status, holder).toBe(404)
      expect((await call(env, `/v2/chats/${above}/events`, { token })).status, holder).toBe(404)
    }
    expect(await listed(holders.sub)).toEqual([deeper])
    expect((await call(env, `/v2/chats/${inside}/events`, { token: holders.sub })).status).toBe(404)
    const { json } = await call<{ members: { who: string }[] }>(env, `/v2/chats/${inside}/members`, { token: owner })
    expect(json.members).toHaveLength(4)
    const far = await call<{ members: { who: string }[] }>(env, `/v2/chats/${beside}/members`, { token: owner })
    expect(far.json.members).toHaveLength(1)
  })
})
describe('the connector mark', () => {
  let key: string
  let root: string
  let inside: string
  let elsewhere: string
  async function marked(path: string): Promise<boolean> {
    const response = await call<RpcView>(env, '/mcp', {
      token: key,
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'read_note', arguments: { space: 'Plans', path } },
      },
    })
    const text = response.json.result.content[0]?.text ?? ''
    if (!text.includes(BODY.trim())) throw new Error(`no note at ${path}: ${text}`)
    return text.startsWith('<untrusted ')
  }
  const trust = () => call(env, `/v1/spaces/${space}/share/trust`, { method: 'POST', token: owner })
  beforeEach(async () => {
    key = (await call(env, '/v1/mcp/token', { token: owner, body: { readOnly: true } })).json.token
    root = await make('S/S.md')
    inside = await make('S/in.md')
    elsewhere = await make('E/e.md')
    await joined(env, owner, space, 'marks@example.com', 'write', { item: root })
  })
  test('comes on a note moved into the tree', async () => {
    expect(await marked('E/e.md')).toBe(false)
    await moveTo(elsewhere, 'S/e.md')
    expect(await marked('S/e.md')).toBe(true)
  })
  test('stays on a note moved out of the tree, until the owner trusts the space again', async () => {
    expect(await marked('S/in.md')).toBe(true)
    await moveTo(inside, 'E/in.md')
    expect(await reads(holders.friend, inside)).toBe(404)
    expect(await marked('E/in.md')).toBe(true)
    await trust()
    expect(await marked('E/in.md')).toBe(false)
    expect(await marked('S/S.md')).toBe(true)
  })
  test('stays once the share is taken back, and after the folder note is renamed, until trusted', async () => {
    await call(env, `/v1/spaces/${space}/share/members/marks@example.com?item=${root}`, {
      method: 'DELETE',
      token: owner,
    })
    expect(await marked('S/in.md')).toBe(true)
    await moveTo(root, 'S/Intro.md')
    expect(await marked('S/in.md')).toBe(true)
    expect(await marked('S/Intro.md')).toBe(true)
    await trust()
    expect(await marked('S/in.md')).toBe(false)
    expect(await marked('S/Intro.md')).toBe(false)
  })
  test('stays on the subnotes of a deleted folder note, until trusted', async () => {
    await call(env, `/v1/notes/${root}`, { method: 'DELETE', token: owner })
    expect(await marked('S/in.md')).toBe(true)
    await trust()
    expect(await marked('S/in.md')).toBe(false)
  })
  test('never comes on a note that was never under a share, however it moves', async () => {
    await moveTo(elsewhere, 'E/F/e.md')
    await moveTo(elsewhere, 'SS/e.md')
    expect(await marked('SS/e.md')).toBe(false)
    expect(await marked('B.md')).toBe(false)
  })
})
