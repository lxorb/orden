import { beforeEach, describe, expect, test } from 'vitest'
import { claimGuest, type User } from '../src/sync-server/src/api'
import { call, eraseNow, joined, signIn, type TestEnv, testEnv } from './harness'
import { live } from './sync2'

const NO_PATHS_OF_NOTES = ['id', 'user_id', 'name', 'icon', 'tint', 'vault']
const [MINE, THEIRS, NOTE] = ['Docs/mine.url', 'Docs/theirs.webloc', 'Docs/plan.md']
let env: TestEnv
let owner: string
let member: string
let space: string
beforeEach(async () => {
  env = testEnv()
  owner = await signIn(env, 'a@example.com')
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Shared' } })).json.space.id
  member = await joined(env, owner, space, 'b@example.com', 'write')
  for (const [token, path] of [
    [owner, MINE],
    [member, THEIRS],
    [owner, NOTE],
  ] as const) {
    const made = await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content: 'words\n' } })
    expect(made.status, made.text).toBe(201)
  }
})
const setup = async (token: string) =>
  (await call(env, `/v1/spaces/${space}/setup`, { token })).json as unknown as Record<string, unknown>
const put = async (token: string, name: string, value: unknown, was?: object) =>
  call(env, `/v1/spaces/${space}/${name}`, {
    method: 'PUT',
    token,
    body: { tints: {}, [name]: value, was: { tints: {}, ...(was ?? (await setup(token))) } },
  })
const map = (value: unknown, ...paths: string[]) => Object.fromEntries(paths.map((path) => [path, value]))
const list = (_: unknown, ...paths: string[]) => paths
describe('what a space tells each person of a web page', () => {
  test('is only of their own, in every column a space has, and in every answer', async () => {
    const named = env.db.prepare('pragma table_info(spaces)').all() as { name: string; type: string }[]
    const texts = named.filter(({ name, type }) => type.toLowerCase() === 'text' && !NO_PATHS_OF_NOTES.includes(name))
    const row = env.db.prepare('select * from spaces where id = ?').get(space) as Record<string, unknown>
    let told = 0
    for (const { name } of texts) {
      for (const value of [
        map(5, MINE, THEIRS),
        map('star', MINE, THEIRS),
        map('red', MINE, THEIRS),
        [MINE, THEIRS],
        { Docs: ['mine.url', 'theirs.webloc'] },
      ]) {
        env.db.prepare(`update spaces set ${name} = ? where id = ?`).run(JSON.stringify(value), space)
        const answers = await Promise.all([
          call(env, `/v1/spaces/${space}/setup`, { token: owner }),
          call(env, `/v1/spaces/${space}`, { method: 'PATCH', token: owner, body: { icon: null } }),
          ...['archived', 'excluded', 'arranged', 'graph', 'icons'].map((one) =>
            put(owner, one, one === 'excluded' ? [] : {}, { [one]: 'older' }),
          ),
        ])
        for (const { text } of answers) {
          expect(text, name).not.toContain('theirs')
          told += Number(text.includes('mine'))
        }
        env.db.prepare(`update spaces set ${name} = ? where id = ?`).run(row[name] as string, space)
      }
    }
    expect(told).toBeGreaterThan(0)
  })
  test.each([
    ['archived', 5, map],
    ['excluded', null, list],
    ['icons', 'star', map],
  ] as const)('stays theirs when another person writes the %s', async (name, value, of) => {
    expect((await put(member, name, of(value, THEIRS, NOTE))).status).toBe(200)
    expect((await setup(owner))[name]).toEqual(of(value, NOTE))
    const answer = await put(owner, name, of(value, MINE), { [name]: of(value, NOTE) })
    expect([answer.status, answer.json[name]]).toEqual([200, of(value, MINE)])
    expect((await setup(owner))[name]).toEqual(of(value, MINE))
    expect((await setup(member))[name]).toEqual(of(value, THEIRS))
    const row = env.db.prepare(`select ${name} as held from spaces where id = ?`).get(space) as { held: string }
    expect(row.held).not.toContain('Docs/')
    await put(owner, name, of(value, MINE, THEIRS))
    expect((await setup(member))[name]).toEqual(of(value, THEIRS))
    await put(member, name, of(value), { [name]: of(value, THEIRS) })
    await put(owner, name, of(value, THEIRS))
    expect((await setup(member))[name]).toEqual(of(value))
  })
  test.each([
    ['archived', 5, map],
    ['excluded', null, list],
    ['icons', 'star', map],
  ] as const)(
    'follows its row to another name, and leaves nothing at the old one, in the %s',
    async (name, value, of) => {
      const made = env.db.prepare('select id, seq from notes where path = ?').get(THEIRS) as { id: string; seq: number }
      await put(member, name, of(value, THEIRS))
      const op = { op: 'op-1', t: 'rename', id: made.id, name: 'theirs.txt', seen: made.seq }
      live(env)
      await call(env, `/v2/spaces/${space}/prepare`, { method: 'POST', token: member })
      const answer = await call(env, `/v2/spaces/${space}/ops`, { token: member, body: { ops: [op] } })
      expect(answer.json).toMatchObject({ results: [{ ok: true }] })
      expect((await put(member, name, of(value, 'Docs/theirs.txt'), { [name]: of(value, THEIRS) })).status).toBe(200)
      expect((await setup(owner))[name]).toEqual(of(value))
      expect((await setup(member))[name]).toEqual(of(value, 'Docs/theirs.txt'))
      await call(env, `/v1/spaces/${space}/notes`, { token: member, body: { path: THEIRS, content: 'w' } })
      expect((await setup(member))[name]).toEqual(of(value, 'Docs/theirs.txt'))
      await call(env, `/v1/notes/${made.id}`, { method: 'DELETE', token: member })
      expect(env.db.prepare('select deleted from notes where id = ?').get(made.id)).toEqual({ deleted: 1 })
      await put(member, name, of(value, 'Docs/theirs.txt', NOTE))
      expect((await setup(owner))[name]).toEqual(of(value, NOTE))
      expect((await setup(member))[name]).toEqual(of(value, NOTE, 'Docs/theirs.txt'))
    },
  )
  test.each([
    ['archived', 5, map],
    ['excluded', null, list],
    ['icons', 'star', map],
  ] as const)(
    'that stood in the list of all before stays until its person writes, in the %s',
    async (name, value, of) => {
      const held = () => env.db.prepare(`select ${name} as held from spaces where id = ?`).get(space)
      env.db.prepare(`update spaces set ${name} = ? where id = ?`).run(JSON.stringify(of(value, THEIRS)), space)
      expect((await put(owner, name, of(value, NOTE), { [name]: of(value) })).status).toBe(200)
      expect((await setup(owner))[name]).toEqual(of(value, NOTE))
      expect((await setup(member))[name]).toEqual(of(value, THEIRS, NOTE))
      await put(member, name, of(value, THEIRS, NOTE))
      expect(held()).toEqual({ held: JSON.stringify(of(value, NOTE)) })
      expect((await setup(member))[name]).toEqual(of(value, NOTE, THEIRS))
    },
  )
  test('moves with a guest who gets an account, and goes with the account', async () => {
    env.db.prepare("insert into guests (id, name, created_at) values ('g1', 'Guest', 1)").run()
    env.db
      .prepare(
        `insert into guest_members (space_id, guest_id, item, role, created_at, joined_at)
         values (?, 'g1', '', 'write', 1, 1)`,
      )
      .run(space)
    env.db
      .prepare(
        `insert into space_bookmarks (space_id, holder, bookmarks, updated_at)
         values (?1, 'guest:g1', '[]', 1), (?1, 'guest:g1/lists', '{"archived":{"Docs/early.url":5}}', 1)`,
      )
      .run(space)
    await signIn(env, 'c@example.com')
    const user = env.db.prepare("select id, email from users where email = 'c@example.com'").get() as User
    await claimGuest(env, 'g1', user)
    const holders = () => env.db.prepare('select holder from space_bookmarks order by holder').all()
    expect(holders()).toEqual([{ holder: `user:${user.id}` }, { holder: `user:${user.id}/lists` }])
    await eraseNow(env, user)
    expect(holders()).toEqual([])
  })
  test('a page not on the server yet is told to the person who wrote of it, and to nobody else', async () => {
    await put(member, 'archived', map(5, 'Docs/early.url'))
    expect([(await setup(owner)).archived, (await setup(member)).archived]).toEqual([{}, map(5, 'Docs/early.url')])
  })
})
