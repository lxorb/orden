import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Op } from '@orden/sync-core'
import { prepareSpace } from '../src/sync-server-engine/src/sync2/prepare'
import { call, joined, signIn, testEnv, type TestEnv } from './harness'
import { live } from './sync2'

let env: TestEnv
let owner: string
let space: string
async function make(path: string): Promise<string> {
  const made = await call(env, `/v1/spaces/${space}/notes`, { token: owner, body: { path, content: '# Words\n' } })
  return made.json.note.id
}
beforeEach(async () => {
  env = testEnv()
  live(env)
  owner = await signIn(env, 'owner@example.com')
  space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Plans' } })).json.space.id
})
afterEach(() => env.close())
test('a share keeps the width it was made with', async () => {
  const [note, beside] = [await make('Team/Team.md'), await make('Team/Beside.md')]
  const friend = await joined(env, owner, space, 'friend@example.com', 'read', { item: note })
  const reads = async (id: string) => (await call(env, `/v1/notes/${id}`, { token: friend })).status
  expect([await reads(note), await reads(beside)]).toEqual([200, 200])
  await prepareSpace(env, space)
  const folder = env.db.prepare("select id from folders where space_id = ? and name = 'Team'").get(space) as {
    id: string
  }
  const rename = (id: string, name: string, parent?: string) =>
    ({ op: crypto.randomUUID(), t: parent ? 'move' : 'rename', id, name, parent, seen: 1_000_000 }) as unknown as Op
  const ops = [rename(folder.id, 'Crew'), rename(note, 'Crew.md', folder.id)]
  const renamed = await call(env, `/v2/spaces/${space}/ops`, { token: owner, body: { ops } })
  expect(renamed.status).toBe(200)
  expect([await reads(note), await reads(beside)]).toEqual([200, 200])
})
