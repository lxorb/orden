import { beforeEach, describe, expect, test } from 'vitest'
import { call, type TestEnv, testEnv } from './harness'
import { type Computer, computer, type Hubs, hubs } from './hub-fakes'

let env: TestEnv
let running: Hubs
let owner: Computer
let member: Computer
let space: string
beforeEach(async () => {
  env = testEnv()
  running = hubs(env)
  env.HUB = running.HUB
  owner = await computer(env, running, 'owner@example.com', 'Laptop')
  member = await computer(env, running, 'member@example.com', 'Member')
  space = (env.db.prepare('select id from spaces where user_id = ?').get(owner.user) as { id: string }).id
  env.db
    .prepare(
      `insert into space_members (space_id, email, item, role, created_at, joined_at)
       values (?, 'member@example.com', '', 'write', 1, 1)`,
    )
    .run(space)
})
const folder = (id: string, parent: string | null, name: string, pos: string | null = null, deleted = 0) =>
  env.db
    .prepare(
      `insert into folders (id, space_id, parent_id, name, name_key, seq, updated_at, pos, deleted)
       values (?, ?, ?, ?, ?, 1, 1, ?, ?)`,
    )
    .run(id, space, parent, name, name, pos, deleted)
const note = (id: string, parent: string | null, name: string, pos: string | null = null) =>
  env.db
    .prepare(
      `insert into notes (id, space_id, folder_id, path, name, name_key, kind, hash, seq, updated_at, pos)
       values (?, ?, ?, ?, ?, ?, 'note', '', 1, 1, ?)`,
    )
    .run(id, space, parent, id, name, name, pos)
const put = async (by: Computer, arranged: object, was?: object) => {
  const body = { arranged, ...(was && { was: { arranged: was } }) }
  const path = `/v1/spaces/${space}/arranged`
  const answer = await call(env, path, { token: by.token, method: 'PUT', body, settles: true })
  expect(answer.status).toBe(200)
  expect(answer.json).toEqual({ arranged })
}
const held = () =>
  JSON.parse(
    (env.db.prepare('select arranged from spaces where id = ?').get(space) as { arranged: string }).arranged,
  ) as unknown
const pokes = () => running.asked.splice(0).filter((one) => one.ask === 'changed').length
describe('the order of a space whose rows have places', () => {
  beforeEach(() => {
    folder('work', null, 'Work', 'b')
    folder('deep', 'work', 'Deep: one', 'c')
    folder('old', null, 'Old')
    note('Old/a.md', 'old', 'a.md')
    note('Old/z.md', 'old', 'z.md')
    folder('gone', null, 'Gone', null, 1)
    note('plan', null, 'Q: plan.md', 'a')
    note('a', 'work', 'a.md', 'd')
    note('b', 'work', 'b.md', 'b')
    note('loose', 'work', 'loose.md')
    note('in', 'deep', 'in.md', 'a')
    note('lost', 'gone', 'lost.md', 'a')
    note('mine.url', null, 'mine.url', 'c')
    folder('links', null, 'Links')
    note('a.url', 'links', 'a.url', 'a')
    note('b.url', 'links', 'b.url', 'b')
    pokes()
  })
  const rows = { '': ['Q: plan.md', 'Work'], Work: ['b.md', 'Deep: one', 'a.md'], 'Work/Deep: one': ['in.md'] }
  test('is what the rows say, without what only its maker sees, whatever two apps send, and is told of once', async () => {
    const windows = {
      '': ['Q_ plan.md', 'Work', 'mine.url'],
      Work: ['b.md', 'Deep_ one', 'a.md'],
      'Work/Deep_ one': ['in.md'],
    }
    await call(env, `/v2/spaces/${space}/prepare`, { token: owner.token, method: 'POST' })
    pokes()
    await put(owner, windows)
    expect(held()).toEqual(rows)
    expect(pokes()).toBe(1)
    for (let round = 0; round < 3; round++) {
      await put(member, { ...rows, Work: ['a.md'] }, round ? windows : rows)
      await put(owner, { ...windows, Links: ['a.url'] })
      await put(member, { ...rows, Links: ['b.url'] })
    }
    expect(held()).toEqual(rows)
    expect(pokes()).toBe(0)
  })
  test('holds and gives out only what everybody in the space sees', async () => {
    folder('free', null, 'Free')
    note('Free/c.url', 'free', 'c.url')
    note('Free/a.md', 'free', 'a.md')
    note('Free/b.md', 'free', 'b.md')
    await put(owner, { Free: ['b.md', 'c.url', 'Nobody.md', 'a.md'], Links: ['a.url'] })
    expect(held()).toEqual({ ...rows, Free: ['b.md', 'a.md'] })
    const older = { Free: ['c.url', 'a.md'], Links: ['a.url', 'b.url'] }
    env.db.prepare('update spaces set arranged = ? where id = ?').run(JSON.stringify(older), space)
    const setup = await call(env, `/v1/spaces/${space}/setup`, { token: member.token })
    expect((setup.json as unknown as { arranged: object }).arranged).toEqual({ Free: ['a.md'] })
  })
  test('keeps the order an app from before places gives a folder in which nothing has one', async () => {
    await put(owner, { Old: ['z.md', 'a.md'], Gone: ['lost.md'], Nowhere: ['x.md'] })
    expect(held()).toEqual({ ...rows, Old: ['z.md', 'a.md'] })
    pokes()
    await put(owner, { Old: ['a.md', 'z.md'] })
    expect(held()).toEqual({ ...rows, Old: ['a.md', 'z.md'] })
    expect(pokes()).toBe(1)
  })
  test('is left as it stands when the rows say more than the space holds', async () => {
    await put(owner, {})
    for (let at = 0; at < 300; at++) note(`n${at}`, 'work', `${String(at).padStart(150, 'n')}.md`, `e${at}`)
    pokes()
    await put(owner, { Work: ['a.md'] })
    expect(held()).toEqual(rows)
    expect(pokes()).toBe(0)
  })
})
test('the order of a space in which nothing has a place is the one that was sent, of what is there', async () => {
  folder('work', null, 'Work')
  note('Work/b.md', 'work', 'b.md')
  note('Work/a.md', 'work', 'a.md')
  await put(owner, { Work: ['b.md', 'a.md'], Nowhere: ['x.md'] })
  expect(held()).toEqual({ Work: ['b.md', 'a.md'] })
})
