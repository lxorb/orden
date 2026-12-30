import { beforeEach, describe, expect, test } from 'vitest'
import { chatText } from '@orden/chats'
import { chatListOf } from '@orden/chats/wire'
import { subprotocol } from '@orden/rooms'
import { type PullResponse, type PushResponse, seedUpdate } from '@orden/sync-core'
import * as Y from 'yjs'
import { spacesFor } from '../src/sync-server-machines/src/mcp/tools'
import { chatLogs } from './chat-fakes'
import {
  call,
  chatsOn,
  joined,
  type Reply,
  type RpcView,
  type ShareView,
  signIn,
  testEnv,
  type TestEnv,
} from './harness'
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
const ask = <T = Reply>(as: string, method: string, path: string, body?: object) =>
  call<T>(env, path, { method, token: as, ...(body && { body }) })
const at = (path: string) => {
  const id = ids[path]
  if (!id) throw new Error(`no note at ${path}`)
  return id
}
async function make(path: string, content = BODY, into = space): Promise<string> {
  const made = await ask(owner, 'POST', `/v1/spaces/${into}/notes`, { path, content })
  if (made.status !== 201) throw new Error(`${path}: ${made.text}`)
  return made.json.note.id
}
async function moveTo(id: string, path: string): Promise<void> {
  const { note, content } = (await ask(owner, 'GET', `/v1/notes/${id}`)).json
  const moved = await ask(owner, 'PUT', `/v1/notes/${id}`, { path, content, baseVersion: note.version })
  if (moved.status !== 200) throw new Error(`move to ${path}: ${moved.text}`)
}
const reads = async (token: string, id: string) => (await ask(token, 'GET', `/v1/notes/${id}`)).status
const userOf = async (token: string) => (await ask(token, 'GET', '/v1/me')).json.user.id
const sheet = async (item: string, into = space) =>
  (await ask<Sheet>(owner, 'GET', `/v1/spaces/${into}/share?item=${item}`)).json
const tree = (token: string, id: string) => ask<TreeView>(token, 'GET', `/v1/shared/${id}/tree`)
const takeOut = (email: string, item: string) =>
  ask(owner, 'DELETE', `/v1/spaces/${space}/share/members/${email}?item=${item}`)
const grant = (email: string, item: string, role: 'write' | 'read') =>
  env.db
    .prepare(
      `insert into space_members (space_id, email, item, role, joined_at, created_at)
       values (?, ?, ?, ?, 1, 1)`,
    )
    .run(space, email, item, role)
function enter(token: string, id: string) {
  return call(env, `/rooms/${id}`, { headers: { upgrade: 'websocket', 'sec-websocket-protocol': subprotocol(token) } })
}
function roomsTold(): { note: string; who: string | null }[] {
  const told: { note: string; who: string | null }[] = []
  const { ROOMS } = live(env)
  env.ROOMS = {
    idFromName: (name: string) => name,
    get: (name: string) => ({
      fetch: (request: Request) => {
        const who = request.headers.get('x-orden-revoked')
        if (!who) return ROOMS.get(ROOMS.idFromName(name)).fetch(request)
        told.push({ note: name, who })
        return Promise.resolve(new Response(null, { status: 204 }))
      },
    }),
  } as unknown as DurableObjectNamespace
  return told
}
const open = (id: string, who: string) =>
  env.db.prepare('insert into room_sockets (note_id, space_id, who, opened_at) values (?, ?, ?, 1)').run(id, space, who)
const connector = async (as: string) => (await ask(as, 'POST', '/v1/mcp/token', { readOnly: true })).json.token
async function told(key: string, path: string, from = 'Plans'): Promise<string> {
  const params = { name: 'read_note', arguments: { space: from, path } }
  const { json } = await ask<RpcView>(key, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params })
  return json.result.content[0]?.text ?? ''
}
beforeEach(async () => {
  env = testEnv()
  live(env)
  owner = await signIn(env, OWNER)
  space = (await ask(owner, 'POST', '/v1/spaces', { name: 'Plans' })).json.space.id
  other = (await ask(owner, 'POST', '/v1/spaces', { name: 'Other' })).json.space.id
  await chatsOn(env, owner, space)
  await chatsOn(env, owner, other)
  ids = {}
  for (const path of PATHS) {
    ids[path] = await (path.startsWith('other:') ? make(path.slice(6), BODY, other) : make(path))
  }
  const root = at('A/A.md')
  await make('A/A.md', BODY, other)
  const friend = await joined(env, owner, space, FRIEND, 'write', { item: root })
  const sub = await joined(env, owner, space, SUB, 'write', { item: at('A/C/C.md') })
  const link = { role: 'write', mode: 'open' }
  const { json } = await ask<ShareView>(owner, 'PUT', `/v1/spaces/${space}/share/link?item=${root}`, link)
  const join = /\/join\/[a-f0-9]+/.exec(json.link?.url ?? '')?.[0]
  if (!join) throw new Error('no link was made')
  const guest = (await call(env, `/v1${join}`, { method: 'POST', body: { name: 'Ada' } })).json.token
  const linked = await signIn(env, LINKED)
  await ask(linked, 'POST', `/v1${join}`)
  holders = { friend, guest, linked, sub }
})
const REACHES: Record<keyof typeof holders, readonly string[]> = {
  friend: COVERED,
  guest: COVERED,
  linked: COVERED,
  sub: ['A/C/C.md', 'A/C/D.md'],
}
const opened = ({ status }: { status: number }) => {
  if (status !== 200 && status !== 404) throw new Error(`answered ${status}`)
  return status === 200
}
const granted = (result: object | undefined) => {
  if (result && 'refused' in result && result.refused === 'gone') return false
  expect(result).not.toHaveProperty('refused')
  return true
}
const ROUTES: [what: string, go: (token: string, id: string) => Promise<boolean>][] = [
  ['a v1 read', async (token, id) => opened(await ask(token, 'GET', `/v1/notes/${id}`))],
  [
    'a v1 write',
    async (token, id) => {
      const baseVersion = (await ask(owner, 'GET', `/v1/notes/${id}`)).json.note.version
      return opened(await ask(token, 'PUT', `/v1/notes/${id}`, { content: `${BODY}\nmore`, baseVersion }))
    },
  ],
  [
    'a v2 pull',
    async (token, id) => {
      const docs = [{ id, epoch: 1, sv: Y.encodeStateVector(new Y.Doc()) }]
      return granted((await framed<PullResponse>(env, '/v2/docs/pull', token, { docs })).value.docs[0])
    },
  ],
  [
    'a v2 push',
    async (token, id) => {
      const doc = new Y.Doc()
      Y.applyUpdateV2(doc, seedUpdate(id, 1, BODY))
      const base = Y.encodeStateVector(doc)
      doc.getText('text').insert(0, 'x')
      const update = Y.encodeStateAsUpdateV2(doc, base)
      const docs = [{ id, push: `p-${id.slice(0, 6)}-${token.slice(0, 6)}`, epoch: 1, seq: 1, base, update, at: 1 }]
      return granted((await framed<PushResponse>(env, '/v2/docs/push', token, { docs })).value.docs[0])
    },
  ],
  [
    'the room door',
    async (token, id) => {
      env.ROOMS = doorway().ROOMS
      const { status, shut } = await enter(token, id)
      return opened({ status: shut?.code === 4404 ? 404 : status })
    },
  ],
  ['the shared tree', async (token, id) => opened(await tree(token, id))],
]
describe.each(ROUTES)('a note shared with its subnotes, through %s', (_, go) => {
  test.each(Object.keys(REACHES) as (keyof typeof holders)[])(
    'opens to the %s exactly what lies under the share',
    async (holder) => {
      for (const path of PATHS) {
        expect(await go(holders[holder], at(path)), path).toBe(REACHES[holder].includes(path))
      }
    },
  )
  test('refuses a stranger', async () => {
    const stranger = await signIn(env, 'nobody@example.com')
    for (const path of COVERED) expect(await go(stranger, at(path)), path).toBe(false)
  })
})
describe('the bounds', () => {
  test('an index note of any case shares its folder, a folder note of another case does not', async () => {
    for (const [shared, inside, outside] of [
      ['N/index.md', ['N/x.md', 'N/_index.md'], ['Nb/x.md']],
      ['M/Index.md', ['M/y.md'], []],
      ['Q/q.md', [], ['Q/z.md']],
    ] as const) {
      const item = await make(shared)
      const reader = await joined(env, owner, space, `${shared.charAt(0)}@example.com`, 'read', { item })
      expect(await reads(reader, item)).toBe(200)
      for (const path of inside) {
        const id = await make(path)
        expect(await reads(reader, id), path).toBe(200)
        expect(await reads(holders.friend, id), path).toBe(404)
      }
      for (const path of outside) expect(await reads(reader, await make(path)), path).toBe(404)
    }
  })
  test('a note that is not its folder note shares nothing beside it', async () => {
    const beside = [...['A/A.md', 'A/C/C.md', 'A/C/D.md', 'AB/AB.md'].map(at), await make('# x.md')]
    for (const [nth, item] of [at('A/B.md'), await make('.md'), await make('A/.md')].entries()) {
      const reader = await joined(env, owner, space, `plain${nth}@example.com`, 'read', { item })
      expect(await reads(reader, item)).toBe(200)
      for (const id of beside) expect(await reads(reader, id)).toBe(404)
    }
  })
  test('a terminal and a web page under the share stay shut', async () => {
    const term = await make('A/run.md', '')
    env.db.prepare("update notes set path = 'A/run.term', name = 'run.term', kind = 'term' where id = ?").run(term)
    const web = await make('A/site.url', '[InternetShortcut]\nURL=https://example.com\n')
    const listed = (await tree(holders.friend, at('A/A.md'))).json.notes.map((one) => one.id)
    expect(listed).not.toContain(term)
    expect(listed).not.toContain(web)
    env.ROOMS = doorway().ROOMS
    for (const token of [holders.friend, holders.guest]) {
      expect((await enter(token, term)).shut?.code).toBe(4404)
      expect(await reads(token, web)).toBe(404)
    }
    expect((await enter(owner, term)).status).toBe(200)
  })
  test('a deleted note under the share is refused', async () => {
    await ask(owner, 'DELETE', `/v1/notes/${at('A/B.md')}`)
    expect(await reads(holders.friend, at('A/B.md'))).toBe(404)
    expect(await reads(holders.friend, at('A/C/C.md'))).toBe(200)
  })
  test('the stronger of a share and the one above it holds, note by note', async () => {
    grant(SUB, at('A/A.md'), 'read')
    const door = doorway()
    env.ROOMS = door.ROOMS
    for (const [path, writes] of [
      ['A/B.md', 'no'],
      ['A/C/C.md', 'yes'],
      ['A/C/D.md', 'yes'],
    ] as const) {
      expect((await enter(holders.sub, at(path))).status, path).toBe(200)
      expect(door.asked.at(-1)?.get('x-orden-write'), path).toBe(writes)
    }
  })
})
describe('moves and renames', () => {
  test('a note moved out of the tree is refused at once, and let in again once back', async () => {
    const note = at('A/B.md')
    await moveTo(note, 'Private/B.md')
    expect(await reads(holders.friend, note)).toBe(404)
    expect(await reads(holders.guest, note)).toBe(404)
    await moveTo(note, 'A/B.md')
    expect(await reads(holders.friend, note)).toBe(200)
    expect(await reads(holders.sub, note)).toBe(404)
  })
  test('a folder note renamed keeps its folder, and one moved out of it lets go of the rest', async () => {
    const [note, inside, deeper] = [at('A/A.md'), at('A/B.md'), at('A/C/C.md')]
    const seen = async () => [
      await reads(holders.friend, note),
      await reads(holders.friend, inside),
      await reads(holders.friend, deeper),
    ]
    const shown = async () =>
      (await call<{ subnotes: number }>(env, `/v1/spaces/${space}/share?item=${note}`, { token: owner })).json.subnotes
    const said = async () => {
      const theirs = await call<{ shared: { id: string; folder: boolean }[] }>(env, '/v1/shared', {
        token: holders.friend,
      })
      const ours = (await call(env, '/v1/spaces', { token: owner })).json.spaces.find((one) => one.id === space)
      return [theirs.json.shared.find((one) => one.id === note)?.folder, ours?.sharedWithFolder?.includes(note)]
    }
    const before = await shown()
    await moveTo(note, 'A/Intro.md')
    expect([await seen(), await shown(), await said()]).toEqual([[200, 200, 200], before, [true, true]])
    await moveTo(note, 'Private/Intro.md')
    expect([await seen(), await shown(), await said()]).toEqual([[200, 404, 404], 0, [false, false]])
  })
  test('a deleted folder note takes the subnotes with it', async () => {
    await ask(owner, 'DELETE', `/v1/notes/${at('A/A.md')}`)
    for (const path of COVERED) expect(await reads(holders.friend, at(path)), path).toBe(404)
    expect(await reads(holders.sub, at('A/C/D.md'))).toBe(200)
  })
  test('the open rooms of whoever holds a share are asked again after a move, and nobody else', async () => {
    const asked = roomsTold()
    const [friend, me] = [await userOf(holders.friend), await userOf(owner)]
    open(at('A/B.md'), friend)
    open(at('B.md'), me)
    await moveTo(at('A/B.md'), 'Private/B.md')
    expect(asked.filter((one) => one.who === friend).map((one) => one.note)).toEqual([at('A/B.md')])
    expect(asked.some((one) => one.who === me)).toBe(false)
  })
  test('taking the share back closes the rooms of its subnotes and of no note beside it', async () => {
    const asked = roomsTold()
    const friend = await userOf(holders.friend)
    grant(FRIEND, at('AB/AB.md'), 'read')
    for (const path of ['A/B.md', 'A/C/D.md', 'AB/AB.md']) open(at(path), friend)
    await takeOut(FRIEND, at('A/A.md'))
    expect(asked.map((one) => one.note).sort()).toEqual([at('A/B.md'), at('A/C/D.md')].sort())
    expect(await reads(holders.friend, at('A/C/D.md'))).toBe(404)
    expect(await reads(holders.friend, at('AB/AB.md'))).toBe(200)
    expect(await reads(holders.guest, at('A/C/D.md'))).toBe(200)
  })
})
describe('the shared tree', () => {
  test('lists the subtree under the root, paths from its folder', async () => {
    const { json } = await tree(holders.friend, at('A/A.md'))
    expect(json.root).toEqual({ id: at('A/A.md'), path: 'A.md' })
    expect(json.notes.map((one) => [one.path, one.title, one.kind, typeof one.updatedAt])).toEqual([
      ['A.md', 'A', 'note', 'number'],
      ['B.md', 'B', 'note', 'number'],
      ['C/C.md', 'C', 'note', 'number'],
      ['C/D.md', 'D', 'note', 'number'],
    ])
  })
  test.each([
    ['of a shared subnote is only its own branch', 'sub', 'A/C/C.md', ['C.md', 'D.md']],
    ['of a plain note is the note alone', 'friend', 'A/B.md', ['B.md']],
  ] as const)('%s', async (_, holder, path, listed) => {
    const { json } = await tree(holders[holder], at(path))
    expect(json.root.path).toBe(listed[0])
    expect(json.notes.map((one) => one.path)).toEqual(listed)
  })
  test('while the list of shares still names only the root', async () => {
    const { json } = await ask<{ shared: { id: string }[] }>(holders.friend, 'GET', '/v1/shared')
    expect(json.shared.map((one) => one.id)).toEqual([at('A/A.md')])
    const mine = (await ask(owner, 'GET', '/v1/spaces')).json.spaces.find((one) => one.id === space)
    expect(mine?.sharedItems.sort()).toEqual([at('A/A.md'), at('A/C/C.md')].sort())
  })
  test('and the space feed and tree stay shut to whoever holds a note of it', async () => {
    for (const token of Object.values(holders)) {
      const shut = token === holders.guest ? 403 : 404
      expect((await ask(token, 'GET', `/v2/spaces/${space}/feed`)).status).toBe(shut)
      expect((await ask(token, 'POST', `/v2/spaces/${space}/index`, { ids: [] })).status).toBe(shut)
      expect((await ask(token, 'GET', `/v1/spaces/${space}/changes?since=0`)).status).toBe(shut)
    }
  })
})
describe('the share sheet', () => {
  test('counts the subnotes of a folder note and of nothing else', async () => {
    for (const [path, subnotes] of Object.entries({
      'A/A.md': 3,
      'A/C/C.md': 1,
      'A/B.md': 0,
      'AB/AB.md': 0,
      'B.md': 0,
    })) {
      expect((await sheet(at(path))).subnotes, path).toBe(subnotes)
    }
    const whole = await ask<Sheet>(owner, 'GET', `/v1/spaces/${space}/share`)
    expect(whole.json).toMatchObject({ subnotes: 0, inherited: [] })
  })
  test('names what a subnote inherits, nearest first', async () => {
    const { inherited } = await sheet(at('A/C/D.md'))
    expect(inherited.map((one) => one.via)).toEqual(['A/C/C.md', 'A/A.md'].map((path) => ({ id: at(path), path })))
    const [near, top] = inherited
    expect(near?.members.map((one) => one.email)).toEqual([SUB])
    expect(near?.link).toBeNull()
    expect(top?.members).toHaveLength(3)
    expect(top?.members.map((one) => one.email)).toEqual(expect.arrayContaining([FRIEND, LINKED]))
    expect(top?.link).toEqual({ role: 'write', mode: 'open' })
    expect(JSON.stringify(inherited)).not.toContain('/join/')
  })
  test('inherits nothing beside, above or across', async () => {
    for (const path of ['A/A.md', 'AB/AB.md', 'B.md', 'A.md']) {
      expect((await sheet(at(path))).inherited, path).toEqual([])
    }
    expect((await sheet(at('other:A/B.md'), other)).inherited).toEqual([])
  })
})
test('chats under the share open to whoever holds the folder and to nobody beside it', async () => {
  env.CHATS = chatLogs(env).CHATS
  env.HUB = hubs(env).HUB
  async function chatAt(path: string): Promise<string> {
    const { chat } = (await ask<{ chat: string }>(owner, 'POST', '/v2/chats', { space })).json
    await make(path, chatText({ v: 1, chat }))
    return chat
  }
  const listed = async (token: string) =>
    (chatListOf((await ask(token, 'GET', '/v2/chats')).json)?.chats ?? []).map((one) => one.id).sort()
  const events = async (token: string, chat: string) => (await ask(token, 'GET', `/v2/chats/${chat}/events`)).status
  const members = async (chat: string) =>
    (await ask<{ members: object[] }>(owner, 'GET', `/v2/chats/${chat}/members`)).json.members.length
  const inside = await chatAt('A/talk.chat')
  const deeper = await chatAt('A/C/deep.chat')
  const beside = await chatAt('AB/talk.chat')
  const above = await chatAt('top.chat')
  for (const holder of ['friend', 'guest', 'linked'] as const) {
    const token = holders[holder]
    expect(await listed(token), holder).toEqual([inside, deeper].sort())
    expect(await events(token, inside), holder).toBe(200)
    expect(await events(token, beside), holder).toBe(404)
    expect(await events(token, above), holder).toBe(404)
  }
  expect(await listed(holders.sub)).toEqual([deeper])
  expect(await events(holders.sub, inside)).toBe(404)
  expect([await members(inside), await members(beside)]).toEqual([4, 1])
})
describe('the connector', () => {
  test('gives whoever holds the share no way into the space', async () => {
    for (const email of [FRIEND, SUB, LINKED]) {
      const token = await signIn(env, email)
      expect((await spacesFor(env, await userOf(token))).map((one) => one.id)).not.toContain(space)
      expect(await told(await connector(token), 'A/B.md', space)).not.toContain(BODY.trim())
    }
  })
  test('marks every subnote somebody else may write and no note beside them', async () => {
    const key = await connector(owner)
    for (const path of COVERED) expect(await told(key, path), path).toMatch(/^<untrusted source="shared note/)
    for (const path of ['AB/AB.md', 'B.md', 'A.md']) expect(await told(key, path), path).not.toContain('untrusted')
    expect(await told(key, 'A/B.md', 'Other')).not.toContain('untrusted')
  })
  describe('whose mark', () => {
    const MARKS = 'marks@example.com'
    let key: string
    let root: string
    let inside: string
    let elsewhere: string
    async function marked(path: string): Promise<boolean> {
      const text = await told(key, path)
      if (!text.includes(BODY.trim())) throw new Error(`no note at ${path}: ${text}`)
      return text.startsWith('<untrusted ')
    }
    const trust = () => ask(owner, 'POST', `/v1/spaces/${space}/share/trust`)
    beforeEach(async () => {
      key = await connector(owner)
      root = await make('S/S.md')
      inside = await make('S/in.md')
      elsewhere = await make('E/e.md')
      await joined(env, owner, space, MARKS, 'write', { item: root })
    })
    test('comes on a note moved into the tree', async () => {
      expect(await marked('E/e.md')).toBe(false)
      await moveTo(elsewhere, 'S/e.md')
      expect(await marked('S/e.md')).toBe(true)
    })
    test('stays on a note moved out of the tree, until the owner trusts the space again', async () => {
      expect(await marked('S/in.md')).toBe(true)
      await moveTo(inside, 'E/in.md')
      expect(await marked('E/in.md')).toBe(true)
      await trust()
      expect(await marked('E/in.md')).toBe(false)
      expect(await marked('S/S.md')).toBe(true)
    })
    test('stays once the share is taken back, and after the folder note is renamed, until trusted', async () => {
      await takeOut(MARKS, root)
      expect(await marked('S/in.md')).toBe(true)
      await moveTo(root, 'S/Intro.md')
      for (const mark of [true, false]) {
        expect(await marked('S/in.md')).toBe(mark)
        expect(await marked('S/Intro.md')).toBe(mark)
        await trust()
      }
    })
    test('stays on the subnotes of a deleted folder note, until trusted', async () => {
      await ask(owner, 'DELETE', `/v1/notes/${root}`)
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
})
