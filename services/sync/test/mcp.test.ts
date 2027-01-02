import { beforeEach, describe, expect, test } from 'vitest'
import { QUOTA } from '../src/sync-server/src/storage'
import { call, joined, revOf, type RpcView, signIn, testEnv, type TestEnv, toolSays } from './harness'

let env: TestEnv
let token: string
let space: string
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, 'a@b.dev')
  space = await newSpace(token, 'Work')
  await addNotes({ 'plan.md': '# Plan\n\nShip the thing.\n' })
})
async function newSpace(owner: string, name: string): Promise<string> {
  return (await call(env, '/v1/spaces', { token: owner, body: { name } })).json.space.id
}
async function strangersSpace(email: string, name: string): Promise<{ token: string; space: string }> {
  const stranger = await signIn(env, email)
  const theirs = await newSpace(stranger, name)
  await call(env, `/v1/spaces/${theirs}/share/invite`, { token: stranger, body: { email: 'a@b.dev', role: 'write' } })
  return { token: stranger, space: theirs }
}
async function addNotes(notes: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(notes)) {
    await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
  }
}
async function connector(readOnly = true, session = token): Promise<string> {
  return (await call(env, '/v1/mcp/token', { token: session, body: { readOnly } })).json.token
}
const rpc = (key: string, method: string, params?: Record<string, unknown>, id: unknown = 1) =>
  call<RpcView>(env, '/mcp', { token: key, body: { jsonrpc: '2.0', id, method, params } })
const tool = (key: string, name: string, args?: Record<string, unknown>) => toolSays(env, key, name, args)
const pathsIn = async (of: string, reader: string) =>
  (await call(env, `/v1/spaces/${of}/changes?since=0`, { token: reader })).json.notes.map((note) => note.path)
describe('handing out a token', () => {
  test('gives one back exactly once, to somebody signed in', async () => {
    const made = await call(env, '/v1/mcp/token', { token, body: { readOnly: true } })
    expect(made.status).toBe(200)
    expect(made.json.token).toMatch(/^orden_/)
    const asked = await call(env, '/v1/mcp/token', { token })
    expect(asked.json.exists).toBe(true)
    expect(asked.json.token).toBeUndefined()
    expect((await call(env, '/v1/mcp/token', { body: {} })).status).toBe(401)
  })
  test('replaces the previous one, and one handed out at the same moment; taken back it is over', async () => {
    const first = await connector()
    env.justBefore(/insert into mcp_tokens/, () =>
      env.db
        .prepare(
          `insert into mcp_tokens (token_hash, user_id, read_only, created_at)
           select 'quicker', id, 1, 0 from users where email = 'a@b.dev'`,
        )
        .run(),
    )
    const second = await connector()
    expect(env.db.prepare('select count(*) as n from mcp_tokens').get()).toEqual({ n: 1 })
    expect((await rpc(first, 'tools/list')).status).toBe(401)
    expect((await rpc(second, 'tools/list')).status).toBe(200)
    await call(env, '/v1/mcp/token', { token, method: 'DELETE' })
    expect((await rpc(second, 'tools/list')).status).toBe(401)
  })
  test('dies with the session it was handed out through, and one that names no session with every other session', async () => {
    const works = async (key: string) => (await call(env, '/v1/spaces', { token: key })).status
    const key = await connector(false, await signIn(env, 'a@b.dev'))
    expect(await works(key)).toBe(200)
    await call(env, '/v1/sessions', { method: 'DELETE', token })
    expect(await works(key)).toBe(401)
    expect((await call(env, '/v1/mcp/token', { token })).json.exists).toBe(false)
    const old = await connector(false, await signIn(env, 'a@b.dev'))
    env.db.exec('update mcp_tokens set session_hash = null')
    expect(await works(old)).toBe(200)
    await call(env, '/v1/sessions', { method: 'DELETE', token })
    expect(await works(old)).toBe(401)
  })
})
describe('the connector', () => {
  test('refuses a caller with no token and one with a token never issued', async () => {
    expect((await call(env, '/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' } })).status).toBe(401)
    expect((await rpc('orden_madeup', 'ping')).status).toBe(401)
  })
  test('introduces itself and lists its tools', async () => {
    const key = await connector()
    const { result } = (await rpc(key, 'initialize')).json
    expect(result.serverInfo.name).toBe('orden')
    expect(result.capabilities.tools).toBeDefined()
    const names = (await rpc(key, 'tools/list')).json.result.tools.map((one) => one.name)
    expect(names).toEqual(expect.arrayContaining(['list_spaces', 'read_note', 'write_note', 'list_backlinks']))
  })
  test('answers a notification with no body, and a method, a request or an id that is none as such', async () => {
    const key = await connector()
    for (const method of ['notifications/initialized', 'notifications/cancelled']) {
      expect((await rpc(key, method)).status).toBe(202)
    }
    expect((await rpc(key, 'tools/nonsense')).json.error.code).toBe(-32601)
    for (const body of [[], null, { jsonrpc: '2.0', id: 1 }]) {
      expect((await call(env, '/mcp', { token: key, body })).status).toBe(400)
    }
    expect((await rpc(key, 'ping')).json.id).toBe(1)
    expect((await rpc(key, 'ping', undefined, { nested: true })).json.id).toBeNull()
  })
  test('says in words which argument is missing or of the wrong kind, and names an unknown tool back', async () => {
    const key = await connector()
    expect(await tool(key, 'list_notes')).toBe('say space')
    expect(await tool(key, 'list_notes', { space: '  ' })).toContain('Which space')
    expect(await tool(key, 'list_notes', { space: 5 })).toBe('list_notes takes space as words.')
    expect(await tool(key, 'read_note', { space: 'Work', path: { a: 1 } })).toBe('read_note takes path as words.')
    expect(await tool(key, 'drop_everything')).toContain('No tool called')
  })
})
describe('reading notes through it', () => {
  test('lists the spaces, and the notes and folders of one by its name or id, an empty folder as well (#2433)', async () => {
    env.db.exec(`insert into folders (id, space_id, parent_id, name, name_key, seq, updated_at) values
      ('trip', '${space}', null, 'Trip', 'trip', 1, 0), ('days', '${space}', 'trip', 'Days', 'days', 1, 0)`)
    const key = await connector()
    expect(await tool(key, 'list_spaces')).toContain('Work')
    for (const named of ['Work', space]) {
      const listed = (await tool(key, 'list_notes', { space: named })).split('\n')
      expect(listed).toEqual(expect.arrayContaining(['Trip/', 'Trip/Days/', 'plan.md']))
    }
    expect(await tool(key, 'list_notes', { space: 'Nowhere' })).toContain('No space')
  })
  test('reads a note, and no path that climbs out of the space', async () => {
    const key = await connector()
    expect(await tool(key, 'read_note', { space: 'Work', path: 'plan.md' })).toContain('Ship the thing.')
    for (const name of ['read_note', 'list_backlinks']) {
      expect(await tool(key, name, { space: 'Work', path: '../../etc/passwd' })).toContain('not a note path')
    }
  })
  test('searches across the account, and says when it did not read every note', async () => {
    const key = await connector()
    expect(await tool(key, 'search_notes', { query: 'ship' })).toContain('plan.md')
    expect(await tool(key, 'search_notes', { query: 'ship '.repeat(201) })).toBe('A search is at most 1000 characters.')
    await addNotes(Object.fromEntries(Array.from({ length: 305 }, (_, at) => [`n${at}.md`, `plain ${at}\n`])))
    await addNotes({ 'zz.md': 'the needleword lives here\n' })
    expect(await tool(key, 'search_notes', { query: 'needleword' })).toMatch(/Nothing found\. I stopped/)
  })
  test('lists past the most read say when they stopped', async () => {
    env.db.exec(`with recursive n(at) as (select 1 union all select at + 1 from n where at < 1000)
      insert into notes (id, space_id, path, seq, version, updated_at, deleted, size, hash, kind)
      select 'f' || at, '${space}', 'filler/f' || printf('%04d', at) || '.md', 5000 + at, 1, 1, 0, 0, '', 'note' from n`)
    const key = await connector()
    expect(await tool(key, 'list_notes', { space: 'Work' })).toMatch(/stopped/i)
    expect(await tool(key, 'list_backlinks', { space: 'Work', path: 'plan.md' })).toMatch(/stopped/i)
  })
})
describe('the notes that link to one note', () => {
  const cases: [string, { notes: Record<string, string>; of: string; found: string[] }][] = [
    [
      'by name, by path and in either spelling, each with its line, a link in code not counted',
      {
        notes: {
          'one.md': '# One\n\nsome words\n\nsee [[plan]]\n',
          'two.md': 'and [the plan](plan.md)\n',
          'three.md': 'write `[[plan]]` to link\n',
        },
        of: 'plan.md',
        found: ['one.md:5', 'two.md:1'],
      },
    ],
    [
      'a path from the top names only the note there',
      { notes: { 'one.md': 'see [[/plan]]\n', 'two.md': 'see [[/notes/plan]]\n' }, of: 'plan.md', found: ['one.md:1'] },
    ],
    [
      'a relative path is read from the folder of its note, a namesake beside it wins',
      {
        notes: {
          'ideas/plan.md': '# Plan\n',
          'other/plan.md': '# Other plan\n',
          'other/a.md': 'see [plan](plan.md)\n',
          'other/b.md': 'see [plan](../ideas/plan.md)\n',
          'ideas/c.md': 'see [plan](./plan.md)\n',
          'ideas/d.md': 'see [plan](plan.md)\n',
        },
        of: 'ideas/plan.md',
        found: ['ideas/c.md:1', 'ideas/d.md:1', 'other/b.md:1'],
      },
    ],
    [
      'a markdown link from the top and by name, as the app finds it',
      {
        notes: {
          'projects/roadmap.md': '# Plan\n',
          'daily/today.md': 'see [roadmap](projects/roadmap.md)\n',
          'daily/later.md': 'see [roadmap](roadmap.md)\n',
          'daily/up.md': 'see [roadmap](../roadmap.md)\n',
          'daily/deep/typo.md': 'see [roadmap](./roadmap.md)\n',
        },
        of: 'projects/roadmap.md',
        found: ['daily/later.md:1', 'daily/today.md:1'],
      },
    ],
    [
      'the namesake beside the note, in folders of capitals',
      {
        notes: { 'A/Sub/Plan.md': '# a\n', 'Z/Sub/Plan.md': '# z\n', 'Z/Sub/Index.md': 'see [plan](Sub/Plan.md)\n' },
        of: 'Z/Sub/Plan.md',
        found: ['Z/Sub/Index.md:1'],
      },
    ],
    [
      'a wikilink counts for the namesake the app opens: beside it, or the nearest to the top',
      {
        notes: {
          'A/Plan.md': '# a\n',
          'B/Plan.md': '# b\n',
          'A/Index.md': 'see [[Plan]]\n',
          'C/Index.md': 'see [[Plan#Goals|the plan]]\n',
        },
        of: 'plan.md',
        found: ['C/Index.md:1'],
      },
    ],
    [
      'a path in a wikilink, from the top or not, names the note there',
      {
        notes: {
          'A/Plan.md': '# a\n',
          'B/Plan.md': '# b\n',
          'A/Index.md': 'see [[B/Plan]]\n',
          'Z/Index.md': 'see [[/b/plan.md]]\n',
        },
        of: 'B/Plan.md',
        found: ['A/Index.md:1', 'Z/Index.md:1'],
      },
    ],
    [
      'names in either form of an accent are one name',
      {
        notes: { 'Cafe\u0301.md': '# cafe\n', 'Index.md': 'see [[Caf\u00e9]]\n' },
        of: 'Cafe\u0301.md',
        found: ['Index.md:1'],
      },
    ],
  ]
  test.each(cases)('%s', async (_, { notes, of, found }) => {
    await addNotes(notes)
    const said = await tool(await connector(), 'list_backlinks', { space: 'Work', path: of })
    expect(said.split('\n').sort()).toEqual(found)
  })
  test('a note nothing links to says so', async () => {
    const said = await tool(await connector(), 'list_backlinks', { space: 'Work', path: 'plan.md' })
    expect(said).toContain('Nothing links to plan.md')
  })
})
describe('writing through it', () => {
  const at = { space: 'Work', path: 'new.md' }
  async function overWhole(key: string, path: string, content: string): Promise<string> {
    const read = await tool(key, 'read_note', { space: 'Work', path })
    return tool(key, 'write_note', { space: 'Work', path, content, if_rev: revOf(read) })
  }
  test('creates and replaces a note where the token allows it, and syncs it, counted in bytes', async () => {
    expect(await tool(await connector(true), 'write_note', { ...at, content: 'hello' })).toContain('only read')
    const key = await connector(false)
    for (const content of ['hello', '🙂']) {
      expect(await overWhole(key, at.path, content)).toContain('Saved')
      expect(await tool(key, 'read_note', at)).toBe(content)
    }
    expect(await pathsIn(space, token)).toContain('new.md')
    expect(env.db.prepare("select size from notes where path = 'new.md'").get()).toEqual({ size: 4 })
  })
  test('never empties a note for content not said, and empties it for content said empty, as on Orden', async () => {
    const key = await connector(false)
    await tool(key, 'write_note', { ...at, content: 'hello' })
    for (const unsaid of [{}, { content: null }, { text: null }]) {
      expect(await tool(key, 'write_note', { ...at, ...unsaid }), JSON.stringify(unsaid)).toBe('say content')
    }
    expect(await tool(key, 'read_note', at)).toBe('hello')
    expect(await tool(key, 'write_note', { ...at, text: '', if_rev: revOf('hello') })).toContain('Saved')
    expect(await tool(key, 'read_note', at)).toBe('')
  })
  test('and a model writing one note over and over keeps a version a few minutes', async () => {
    const key = await connector(false)
    for (let round = 0; round < 20; round++) {
      await overWhole(key, 'plan.md', `round ${round}`)
    }
    expect(await tool(key, 'read_note', { space: 'Work', path: 'plan.md' })).toBe('round 19')
    const kept = env.db
      .prepare(
        `select v.hash as hash, v.device as device from note_versions v
           join notes n on n.id = v.note_id where n.path = 'plan.md' order by v.at`,
      )
      .all() as { hash: string; device: string | null }[]
    expect(kept.length).toBeLessThan(4)
    expect(kept.at(-1)?.device).toMatch(/^program:[0-9a-f]{16}$/)
  })
  test('a note a connector writes is the account’s for everyone, and only the account hears of the connector', async () => {
    env.db.prepare("update users set name = 'Ana Silva'").run()
    const key = await connector(false)
    const friend = await joined(env, token, space, 'friend@example.com', 'write')
    const plan = {
      space: 'Work',
      path: 'plan.md',
      content: 'by the model',
      if_rev: revOf('# Plan\n\nShip the thing.\n'),
    }
    expect(await tool(key, 'write_note', plan)).toContain('Saved')
    expect(await overWhole(key, 'fresh.md', 'new from the model')).toContain('Saved')
    for (const path of ['plan.md', 'fresh.md']) {
      const { id } = env.db.prepare('select id from notes where path = ?').get(path) as { id: string }
      const versions = await call<{ versions: { by: string }[] }>(env, `/v1/notes/${id}/versions`, { token })
      expect(versions.json.versions.map((one) => one.by)).not.toContain('')
      expect(versions.json.versions[0]?.by).toBe('Ana Silva')
      const told = (by: string) =>
        call<{ events: { by: { name: string } | null; ai?: string }[] }>(env, `/v1/notes/${id}/activity`, { token: by })
      expect((await told(token)).json.events[0]).toMatchObject({ by: { name: 'Ana Silva' }, ai: 'Orden connector' })
      const theirs = (await told(friend)).json
      expect(theirs.events[0]?.by?.name).toBe('Ana Silva')
      expect(JSON.stringify(theirs)).not.toContain('connector')
    }
    await addNotes({ 'by hand.md': 'typed\n' })
    expect(env.db.prepare('select count(distinct updated_by) as many from notes').get()).toEqual({ many: 2 })
    const feed = await call<{ items: { by: string }[] }>(env, `/v2/spaces/${space}/feed?since=0`, { token: friend })
    expect(new Set(feed.json.items.map((one) => one.by))).toEqual(new Set(['']))
  })
  test('a new note drops a first heading that is exactly its name, since its title is its name', async () => {
    const key = await connector(false)
    const reads = async (path: string, content: string) => {
      await overWhole(key, path, content)
      return tool(key, 'read_note', { space: 'Work', path })
    }
    expect(await reads('Road trip.md', '# Road trip\n\nPack.\n')).toBe('Pack.\n')
    expect(await reads('Call.md', '# Weekly call\n\nNotes.\n')).toBe('# Weekly call\n\nNotes.\n')
    expect(await reads('Call.md', '# Call\n\nAgain.\n')).toBe('# Call\n\nAgain.\n')
  })
  test('is refused once the account is full', async () => {
    const key = await connector(false)
    env.db
      .prepare(
        `insert into blobs (hash, user_id, size, type, created_at)
         select ?, id, ?, 'image/png', 1 from users`,
      )
      .run('a'.repeat(64), QUOTA)
    expect(await tool(key, 'write_note', { ...at, content: 'x'.repeat(100) })).toContain('out of space')
    expect(await tool(key, 'list_notes', { space: 'Work' })).not.toContain('new.md')
  })
  test('one account cannot reach another', async () => {
    const other = await connector(false, await signIn(env, 'other@b.dev'))
    expect(await tool(other, 'list_spaces')).toBe('Notes')
    expect(await tool(other, 'read_note', { space: 'Work', path: 'plan.md' })).toContain('No space')
  })
})
describe('two spaces of one name', () => {
  const note = { path: 'secret.md', content: 'mine' }
  test('a write goes to the account’s own space, never to somebody else’s of the same name', async () => {
    const theirs = await strangersSpace('x@y.dev', 'WORK')
    await tool(await connector(false), 'write_note', { space: 'Work', ...note })
    expect(await pathsIn(space, token)).toContain('secret.md')
    expect(await pathsIn(theirs.space, theirs.token)).toEqual([])
  })
  test('and asks which, by id, where it owns both or neither', async () => {
    const second = await newSpace(token, 'Work')
    const clubs = [await strangersSpace('x@y.dev', 'Club'), await strangersSpace('z@y.dev', 'Club')]
    const key = await connector(false)
    for (const [name, ids] of [
      ['Work', [space, second]],
      ['Club', clubs.map((one) => one.space)],
    ] as const) {
      const said = await tool(key, 'write_note', { space: name, ...note })
      expect(said).toContain('Name one by its id')
      for (const id of ids) expect(said).toContain(id)
    }
  })
  test('the list names each one by its id, so a shared one is reachable', async () => {
    const theirs = await strangersSpace('x@y.dev', 'Work')
    const listed = await tool(await connector(), 'list_spaces')
    expect(listed).toContain(space)
    expect(listed).toContain(theirs.space)
    expect(listed.split('\n')).toContain('Notes')
  })
})
