import { afterEach, beforeEach, expect, test } from 'vitest'
import { blobSizes } from '../src/sync-server-engine/src/sync2/ops'
import { call, signIn, testEnv, type TestEnv } from './harness'

const hash = (digit: string) => digit.repeat(64)
const all = (digits: string) => digits.split(' ').map(hash)
let env: TestEnv
let space: { id: string; user_id: string }
let other: string
let friend: string
beforeEach(async () => {
  env = testEnv()
  const token = await signIn(env, 'owner@example.com')
  await signIn(env, 'friend@example.com')
  const made = async (name: string) => (await call(env, '/v1/spaces', { token, body: { name } })).json.space.id
  const userOf = (email: string) =>
    (env.db.prepare('select id from users where email = ?').get(email) as { id: string }).id
  space = { id: await made('Here'), user_id: userOf('owner@example.com') }
  other = await made('There')
  friend = userOf('friend@example.com')
})
afterEach(() => env.close())
function blob(of: string, user = space.user_id, size = 1) {
  env.db
    .prepare("insert into blobs (hash, user_id, size, type, created_at) values (?, ?, ?, 'x', 1)")
    .run(of, user, size)
}
let made = 0
function note(inSpace: string, kind: string, of: string, paper: string | null = null, deleted = 0) {
  made += 1
  env.db
    .prepare(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, size, hash, kind, paper)
       values (?, ?, ?, ?, 1, ?, 1, ?, ?, ?)`,
    )
    .run(`made-${made}`, inSpace, `made-${made}`, made, deleted, of, kind, paper)
}
test("a member is told the size of the space's blobs and of their own, and of no others", async () => {
  for (const one of all('0 1 2 3 4 5 6')) blob(one)
  note(space.id, 'file', hash('0'))
  note(space.id, 'pages', 'words', hash('1'))
  note(space.id, 'file', hash('2'), null, 1)
  note(other, 'file', hash('3'))
  note(other, 'pages', 'words', hash('3'))
  note(space.id, 'note', hash('4'))
  env.db.prepare('insert into space_blobs (space_id, hash, created_at) values (?, ?, 1)').run(space.id, hash('5'))
  env.db
    .prepare('update spaces set files = ? where id = ?')
    .run(JSON.stringify([{ path: 'a.pdf', hash: hash('6') }]), space.id)
  blob(hash('0'), friend, 5)
  blob(hash('7'), friend, 7)
  note(space.id, 'file', hash('8'))
  const asked = all('0 1 2 3 4 5 6 7 8 9 a 0')
  expect([...(await blobSizes(env, space, friend, [...asked, hash('A')]))].sort()).toEqual([
    [hash('0'), 5],
    [hash('1'), 1],
    [hash('2'), 1],
    [hash('5'), 1],
    [hash('6'), 1],
    [hash('7'), 7],
  ])
  expect([...(await blobSizes(env, space, null, asked)).keys()].sort()).toEqual(all('0 1 2 5 6'))
  expect([...(await blobSizes(env, space, space.user_id, asked)).keys()].sort()).toEqual(all('0 1 2 3 4 5 6'))
})
test('the sizes are looked up by hash, not by reading every blob of the owner or every note of the space', async () => {
  const seen: string[] = []
  const db = env.DB as unknown as { prepare: (sql: string) => unknown }
  const prepare = db.prepare.bind(db)
  db.prepare = (sql: string) => {
    seen.push(sql)
    return prepare(sql)
  }
  await blobSizes(env, space, friend, [hash('0')])
  expect(seen).toHaveLength(1)
  const plan = (env.db.prepare(`explain query plan ${seen[0]}`).all() as { detail: string }[]).map((one) => one.detail)
  expect(plan.filter((one) => /^(SEARCH|SCAN) [bn]\b/.test(one))).toEqual([
    'SEARCH b USING INDEX sqlite_autoindex_blobs_1 (hash=?)',
    'SEARCH n USING INDEX notes_paper (paper=?)',
    'SEARCH n USING INDEX notes_file_hash (hash=?)',
  ])
})
