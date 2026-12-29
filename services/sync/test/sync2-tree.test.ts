import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, test } from 'vitest'
import type { FeedPage, OpResult, OpsResponse } from '@orden/sync-core'
import { awaitedGrowth, GROWS_AT_MOST, spent } from '../../../scripts/growth'
import { asBeforeTheTree, call, signIn, type TestEnv, testEnv } from './harness'
import { framed, invited, live } from './sync2'

let env: TestEnv
let token: string
let other: string
let space: string
beforeEach(async () => {
  env = testEnv()
  live(env)
  token = await signIn(env, 'tree@example.com')
  other = await signIn(env, 'tree@example.com')
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Tree' } })).json.space.id
  asBeforeTheTree(env)
})
interface Row {
  id: string
  path: string
  folder_id: string | null
  name: string | null
  name_key: string | null
  kind: string
  deleted: number
  seq: number
  version: number
  epoch: number
  epoch_base: string | null
  hash: string
  doc_seq: number | null
}
interface FolderRow {
  id: string
  parent_id: string | null
  name: string
  deleted: number
  seq: number
}
function row(id: string): Row {
  return env.db.prepare('select * from notes where id = ?').get(id) as Row
}
function tables(): Record<string, string> {
  const names = env.db.prepare("select name from sqlite_master where type = 'table'").all() as { name: string }[]
  return Object.fromEntries(
    names.map(({ name }) => [name, JSON.stringify(env.db.prepare(`select * from "${name}"`).all())]),
  )
}
function folders(): FolderRow[] {
  return env.db.prepare('select * from folders where space_id = ? order by name').all(space) as unknown as FolderRow[]
}
async function made(path: string, content = `# ${path}\n`): Promise<string> {
  const answer = await call(env, `/v1/spaces/${space}/notes`, {
    token,
    body: { path, content },
  })
  if (answer.status !== 201) throw new Error(`${path}: ${answer.text}`)
  return answer.json.note.id
}
async function prepare(as = token): Promise<number> {
  const answer = await call<{ cursor: number }>(env, `/v2/spaces/${space}/prepare`, {
    token: as,
    method: 'POST',
  })
  expect(answer.status).toBe(200)
  return answer.json.cursor
}
let counter = 0
function op<T extends Record<string, unknown>>(t: string, fields: T, seen = 0) {
  counter += 1
  return { op: `op-${String(counter)}`, t, seen, ...fields }
}
async function ops(list: readonly object[], as = token): Promise<OpsResponse> {
  const answer = await call<OpsResponse>(env, `/v2/spaces/${space}/ops`, {
    token: as,
    body: { ops: list },
  })
  expect(answer.status, answer.text).toBe(200)
  return answer.json
}
async function one(item: object, as = token): Promise<OpResult> {
  const { results } = await ops([item], as)
  const result = results[0]
  if (!result) throw new Error('no answer')
  return result
}
async function feed(since = 0, as = token): Promise<FeedPage> {
  const answer = await call<FeedPage>(env, `/v2/spaces/${space}/feed?since=${String(since)}`, {
    token: as,
  })
  expect(answer.status).toBe(200)
  return answer.json
}
describe('preparing a space', () => {
  test('places every note by its path, with one row per folder', async () => {
    const a = await made('a.md')
    const b = await made('Work/b.md')
    const c = await made('Work/Deep/c.canvas', '{"nodes":[],"edges":[]}')
    const versions = [a, b, c].map((id) => row(id).version)
    await prepare()
    const [deep, work] = folders()
    expect(work?.name).toBe('Work')
    expect(work?.parent_id).toBeNull()
    expect(deep?.name).toBe('Deep')
    expect(deep?.parent_id).toBe(work?.id)
    expect(row(a)).toMatchObject({ folder_id: null, name: 'a.md', name_key: 'a.md', kind: 'note' })
    expect(row(b)).toMatchObject({ folder_id: work?.id, name: 'b.md', path: 'Work/b.md' })
    expect(row(c)).toMatchObject({ folder_id: deep?.id, name: 'c.canvas', kind: 'canvas' })
    expect([a, b, c].map((id) => row(id).version)).toEqual(versions)
  })
  test('puts every document on the first epoch, seeded from the words it has', async () => {
    const a = await made('a.md', 'hello\n')
    await prepare()
    expect(row(a).epoch).toBe(1)
    expect(row(a).epoch_base).toBe(row(a).hash)
  })
  test('does nothing the second time', async () => {
    await made('Work/b.md')
    const first = await prepare()
    const seqs = env.db.prepare('select id, seq from notes order by id').all()
    expect(await prepare()).toBe(first)
    expect(folders()).toHaveLength(1)
    expect(env.db.prepare('select id, seq from notes order by id').all()).toEqual(seqs)
  })
  test('places many notes in many folders in time that grows with them, not their square', async () => {
    const columns = (env.db.prepare('pragma table_info(notes)').all() as unknown as { name: string }[]).map(
      (one) => one.name,
    )
    const placed = async (count: number) => {
      space = (await call(env, '/v1/spaces', { token, body: { name: 'Many' } })).json.space.id
      asBeforeTheTree(env)
      const seed = await made('F0/S0/seed.md')
      const picked = columns.map((one) =>
        one === 'id'
          ? `printf('%s-%05d', id, value)`
          : one === 'path'
            ? "printf('F%02d/S%d/n%05d.md', value % 40, value % 7, value)"
            : one,
      )
      env.db.exec(
        `with recursive seq(value) as (select 1 union all select value + 1 from seq where value < ${String(count)})
         insert into notes (${columns.join(', ')})
         select ${picked.join(', ')} from seq, notes where notes.id = '${seed}'`,
      )
      const took = await spent(() => prepare())
      expect(folders()).toHaveLength(2 + 40 + 40 * 7)
      expect(row(`${seed}-00123`)).toMatchObject({ name: 'n00123.md', path: 'F03/S4/n00123.md' })
      return took
    }
    expect(await awaitedGrowth(placed, 1500)).toBeLessThan(GROWS_AT_MOST)
  })
  test('joins folders a Linux device spelled two ways, and numbers the later of two notes', async () => {
    const a = await made('Work/a.md')
    const b = await made('work/b.md')
    const upper = await made('Work/A.md')
    const since = (await call(env, `/v1/spaces/${space}/changes?since=0`, { token })).json.cursor
    await prepare()
    expect(folders().map((one) => one.name)).toEqual(['Work'])
    expect(row(a).path).toBe('Work/a.md')
    expect(row(b).path).toBe('Work/b.md')
    expect(row(upper).path).toBe('Work/A 2.md')
    const moved = await call(env, `/v1/spaces/${space}/changes?since=${String(since)}`, { token })
    expect(moved.json.notes.map((one) => one.path).sort()).toEqual(['Work/A 2.md', 'Work/b.md'])
  })
  test('gives a note in Recently deleted the folder it was in, deleted, so a restore brings both', async () => {
    const gone = await made('Old/x.md')
    env.db.prepare('update notes set deleted = 1, deleted_at = 1 where id = ?').run(gone)
    await prepare()
    const [old] = folders()
    expect(old).toMatchObject({ name: 'Old', deleted: 1 })
    expect(row(gone).folder_id).toBe(old?.id)
    expect(await one(op('restore', { id: gone }))).toMatchObject({ ok: true, name: 'x.md' })
    expect(folders()[0]?.deleted).toBe(0)
    expect(row(gone)).toMatchObject({ deleted: 0, path: 'Old/x.md' })
  })
  test('is asked for by words saved into a note in Recently deleted, which bring it back', async () => {
    const gone = await made('Old/x.md')
    env.db.prepare('update notes set deleted = 1, deleted_at = 1 where id = ?').run(gone)
    const answer = await call(env, `/v1/notes/${gone}`, { method: 'PUT', token, body: { content: 'back' } })
    expect(answer.status).toBe(200)
    expect(row(gone)).toMatchObject({ deleted: 0, deleted_at: null, path: 'Old/x.md' })
    expect((await call(env, `/v1/notes/${gone}`, { token })).json.content).toBe('back')
    expect(env.db.prepare('select kind, by_user is null as nobody from note_activity').all()).toEqual([
      { kind: 'restored', nobody: 0 },
    ])
  })
  test('is asked for by the first read of the tree when nobody asked', async () => {
    const a = await made('a.md')
    const page = await feed()
    expect(page.items.map((item) => item.id)).toContain(a)
    expect(row(a).epoch).toBe(1)
  })
  test('lets the feed pass a note an old device wrote while it was prepared only once the note has a name', async () => {
    const a = await made('a.md')
    await prepare()
    const unnamed = (id: string, path: string) => {
      const { next } = env.db.prepare('select next from space_cursor where space_id = ?').get(space) as { next: number }
      env.db
        .prepare(
          `insert into notes (id, space_id, path, seq, version, updated_at, deleted, size, hash)
           values (?, ?, ?, ?, 1, 1, 0, 0, '')`,
        )
        .run(id, space, path, next)
      env.db.prepare('update space_cursor set next = ? where space_id = ?').run(next + 1, space)
    }
    unnamed('early', 'Early/e.md')
    env.justBefore(/update spaces set prepared_at/, () => {
      unnamed('late', 'Late/b.md')
    })
    const heard: string[] = []
    let since = 0
    for (let page = 0; page < 5; page += 1) {
      const read = await feed(since)
      heard.push(...read.items.map((item) => item.id))
      since = read.cursor
      if (!read.more) break
    }
    expect(heard).toEqual(expect.arrayContaining([a, 'early', 'late']))
    expect(row('late')).toMatchObject({ name: 'b.md', path: 'Late/b.md' })
  })
  test('passes a note an old device deleted before the space was prepared, which never gets a name, so a new device hears every note after it', async () => {
    const first = await made('first.md')
    const { next } = env.db.prepare('select next from space_cursor where space_id = ?').get(space) as { next: number }
    env.db
      .prepare(
        `insert into notes (id, space_id, path, seq, version, updated_at, deleted, size, hash)
         values ('gone-long-ago', ?, 'Old/gone.md', ?, 1, 1, 1, 0, '')`,
      )
      .run(space, next)
    env.db.prepare('update space_cursor set next = ? where space_id = ?').run(next + 1, space)
    const a = await made('a.md')
    const b = await made('Work/b.md')
    await prepare()
    const heard: string[] = []
    let since = 0
    for (let page = 0; page < 5; page += 1) {
      const read = await feed(since)
      heard.push(...read.items.map((item) => item.id))
      since = read.cursor
      if (!read.more) break
    }
    expect(heard).toEqual(expect.arrayContaining([first, a, b]))
    expect(row('gone-long-ago').name).toBeNull()
  })
})
describe('tree operations', () => {
  beforeEach(async () => {
    await prepare()
  })
  test('make, rename, move and delete by id, with every path current', async () => {
    const results = await ops([
      op('mkdir', { id: 'f1', parent: null, name: 'Plans' }),
      op('create', { id: 'n1', kind: 'note', parent: 'f1', name: 'Q3.md' }),
      op('rename', { id: 'f1', name: 'Roadmap' }),
    ])
    expect(results.results).toEqual([
      { op: expect.any(String), ok: true, id: 'f1', parent: null, name: 'Plans' },
      { op: expect.any(String), ok: true, id: 'n1', parent: 'f1', name: 'Q3.md' },
      { op: expect.any(String), ok: true, id: 'f1', parent: null, name: 'Roadmap' },
    ])
    expect(row('n1')).toMatchObject({ path: 'Roadmap/Q3.md', epoch: 1, kind: 'note' })
    await one(op('move', { id: 'n1', parent: null, name: 'Q4.md' }))
    expect(row('n1').path).toBe('Q4.md')
    expect(await one(op('delete', { id: 'n1' }, results.cursor + 10))).toMatchObject({ ok: true })
    expect(row('n1').deleted).toBe(1)
  })
  test('number a name that is taken as Windows and a Mac compare names', async () => {
    const results = await ops([
      op('create', { id: 'p1', kind: 'note', parent: null, name: 'Plan.md' }),
      op('create', { id: 'p2', kind: 'note', parent: null, name: 'plan.md' }),
      op('create', { id: 'c1', kind: 'note', parent: null, name: 'Café.md' }),
      op('create', { id: 'c2', kind: 'note', parent: null, name: 'Café.md' }),
    ])
    expect(results.results.map((one) => ('name' in one ? one.name : null))).toEqual([
      'Plan.md',
      'plan 2.md',
      'Café.md',
      'Café 2.md',
    ])
  })
  test('answer a create of words a note of its name already holds with that note, and number other words once (#2433)', async () => {
    const sha = (text: string) => createHash('sha256').update(text).digest('hex')
    await prepare()
    const plan = await made('Plan.md', '# Plan\n\nthe same words\n')
    const results = await ops([
      op('create', { id: 'p2', kind: 'note', parent: null, name: 'Plan.md', hash: sha('# Plan\n\nthe same words\n') }),
      op('create', { id: 'p3', kind: 'note', parent: null, name: 'Plan.md', hash: sha('other words\n') }),
      op('create', { id: 'p4', kind: 'note', parent: null, name: 'Plan.md' }),
    ])
    expect(results.results[0]).toMatchObject({ merged: plan })
    expect(results.results.slice(1).map((one) => ('name' in one ? one.name : null))).toEqual(['Plan 2.md', 'Plan 3.md'])
    env.db.prepare('update notes set hash = ? where id = ?').run(sha('other words\n'), 'p3')
    expect(
      await one(op('create', { id: 'p5', kind: 'note', parent: null, name: 'Plan.md', hash: sha('other words\n') })),
    ).toMatchObject({ merged: 'p3' })
  })
  test('take in a create of the same words only from its folder, and after a rename only by its words (lxorb/orden-issues#2044)', async () => {
    const sha = (text: string) => createHash('sha256').update(text).digest('hex')
    const words = '# Copy\n\nthe same words\n'
    await prepare()
    const draft = await made('Draft.md', words)
    expect(await one(op('rename', { id: draft, name: 'Copy.md' }, 1_000_000))).toMatchObject({ name: 'Copy.md' })
    expect(await one(op('mkdir', { id: 'w', parent: null, name: 'Work' }))).toMatchObject({ ok: true })
    const results = await ops([
      op('create', { id: 'c1', kind: 'note', parent: 'w', name: 'Copy.md', hash: sha(words) }),
      op('create', { id: 'c2', kind: 'note', parent: null, name: 'Copy.md', hash: sha('other words\n') }),
      op('create', { id: 'c3', kind: 'note', parent: null, name: 'Copy.md', hash: sha(words) }),
    ])
    expect(results.results).toEqual([
      expect.objectContaining({ ok: true, id: 'c1', parent: 'w', name: 'Copy.md' }),
      expect.objectContaining({ ok: true, id: 'c2', parent: null, name: 'Copy 2.md' }),
      expect.objectContaining({ merged: draft }),
    ])
  })
  test("answer a create of the day's note that is already there with the note", async () => {
    const day = { kind: 'note', parent: null, name: '2026-09-30.md', mergeable: { text: '' } }
    await one(op('create', { id: 'd1', ...day }))
    expect(await one(op('create', { id: 'd2', ...day }, 0), other)).toMatchObject({ merged: 'd1' })
    expect(env.db.prepare("select count(*) as n from notes where id = 'd2'").get()).toEqual({
      n: 0,
    })
  })
  test('refuse a move that would put a folder inside itself', async () => {
    await ops([op('mkdir', { id: 'a', parent: null, name: 'A' }), op('mkdir', { id: 'b', parent: null, name: 'B' })])
    expect(await one(op('move', { id: 'a', parent: 'b' }))).toMatchObject({ ok: true })
    expect(await one(op('move', { id: 'b', parent: 'a' }), other)).toMatchObject({
      refused: 'cycle',
    })
  })
  test('let the later of two renames stand', async () => {
    await one(op('create', { id: 'n', kind: 'note', parent: null, name: 'One.md' }))
    await one(op('rename', { id: 'n', name: 'Two.md' }))
    await one(op('rename', { id: 'n', name: 'Three.md' }), other)
    expect(row('n').path).toBe('Three.md')
  })
  test('bring a deleted folder back, with the folders above it, for a move into it', async () => {
    const { cursor } = await ops([
      op('mkdir', { id: 'outer', parent: null, name: 'Outer' }),
      op('mkdir', { id: 'inner', parent: 'outer', name: 'Inner' }),
      op('create', { id: 'n', kind: 'note', parent: null, name: 'n.md' }),
    ])
    await one(op('delete', { id: 'outer' }, cursor))
    expect(folders().every((one) => one.deleted === 1)).toBe(true)
    expect(await one(op('move', { id: 'n', parent: 'inner' }), other)).toMatchObject({ ok: true })
    expect(folders().every((one) => one.deleted === 0)).toBe(true)
    expect(row('n').path).toBe('Outer/Inner/n.md')
  })
  test('keep something deleted for a rename of it, and bring it back for a move into another folder (lxorb/orden-issues#3016)', async () => {
    const { cursor } = await ops([
      op('mkdir', { id: 'f', parent: null, name: 'Work' }),
      op('create', { id: 'n', kind: 'note', parent: null, name: 'n.md' }),
    ])
    await one(op('delete', { id: 'n' }, cursor))
    await ops([op('rename', { id: 'nobody', name: 'x.md' })], other)
    const before = tables()
    expect(await one(op('rename', { id: 'n', name: 'm.md' }, cursor), other)).toMatchObject({ refused: 'gone' })
    const after = tables()
    expect(Object.keys(after).filter((name) => after[name] !== before[name])).toEqual(['limits', 'tree_ops'])
    expect(row('n')).toMatchObject({ deleted: 1, path: 'n.md' })
    expect(await one(op('move', { id: 'n', parent: 'f', name: 'm.md' }, cursor), other)).toMatchObject({ ok: true })
    expect(row('n')).toMatchObject({ deleted: 0, path: 'Work/m.md' })
  })
  test('bring back for a move only what its device had not heard was deleted, whatever was renamed since (lxorb/orden-issues#3300)', async () => {
    const { cursor } = await ops([
      op('mkdir', { id: 'f', parent: null, name: 'Work' }),
      op('mkdir', { id: 'g', parent: null, name: 'Later' }),
      op('create', { id: 'n', kind: 'note', parent: 'f', name: 'n.md' }),
      op('create', { id: 'm', kind: 'note', parent: 'f', name: 'm.md' }),
    ])
    await one(op('delete', { id: 'f' }, cursor))
    const { cursor: heard } = await ops([op('restore', { id: 'n' })], other)
    await one(op('rename', { id: 'f', name: 'Job' }, heard), other)
    await one(op('move', { id: 'f', parent: 'g' }, heard))
    expect([row('n').deleted, row('m').deleted]).toEqual([0, 1])
    await one(op('move', { id: 'f', parent: null }, cursor), other)
    expect(row('m')).toMatchObject({ deleted: 0, path: 'Job/m.md' })
  })
  test('refuse the delete of a note another device wrote in since the deleting one looked', async () => {
    const id = await made('Plan.md', 'first\n')
    const before = (await feed()).cursor
    const put = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token: other,
      body: { content: 'first\nsecond\n', baseVersion: row(id).version },
    })
    expect(put.status, put.text).toBe(200)
    expect(await one(op('delete', { id }, before))).toMatchObject({ refused: 'edited' })
    expect(row(id).deleted).toBe(0)
    expect(await one(op('delete', { id }, (await feed()).cursor))).toMatchObject({ ok: true })
  })
  test("never stand a device's own writing against its own delete", async () => {
    const id = await made('Plan.md', 'first\n')
    const before = (await feed()).cursor
    await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { content: 'first\nmine\n', baseVersion: row(id).version },
    })
    expect(await one(op('delete', { id }, before))).toMatchObject({ ok: true })
  })
  test('take nothing of a folder another device changed something in since, not even what its device saw (lxorb/orden-issues#2063)', async () => {
    const { cursor } = await ops([
      op('mkdir', { id: 'f', parent: null, name: 'Folder' }),
      op('create', { id: 'seen', kind: 'note', parent: 'f', name: 'seen.md' }),
    ])
    await one(op('create', { id: 'new', kind: 'note', parent: 'f', name: 'new.md' }), other)
    expect(await one(op('delete', { id: 'f' }, cursor))).toMatchObject({ refused: 'edited' })
    expect(row('seen').deleted).toBe(0)
    expect(row('new').deleted).toBe(0)
    expect(folders()[0]?.deleted).toBe(0)
  })
  test('leave a note in a deleted folder that another device moved in, though this one wrote in it', async () => {
    const id = await made('Plan.md', 'first\n')
    const { cursor } = await ops([op('mkdir', { id: 'f', parent: null, name: 'Folder' })])
    await one(op('move', { id, parent: 'f' }, cursor), other)
    const put = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { content: 'first\nmine\n', baseVersion: row(id).version },
    })
    expect(put.status, put.text).toBe(200)
    expect(await one(op('delete', { id: 'f' }, cursor))).toMatchObject({ refused: 'edited' })
    expect(row(id).deleted).toBe(0)
    expect(folders()[0]?.deleted).toBe(0)
  })
  test('leave what is in a folder another device moved into the deleted one unseen', async () => {
    const { cursor: seen } = await ops([
      op('mkdir', { id: 'f', parent: null, name: 'Old' }),
      op('mkdir', { id: 'w', parent: null, name: 'Work' }),
      op('create', { id: 'n', kind: 'note', parent: 'w', name: 'n.md' }),
    ])
    await one(op('move', { id: 'w', parent: 'f' }, seen), other)
    expect(await one(op('delete', { id: 'f' }, seen))).toMatchObject({ refused: 'edited' })
    expect(row('n').deleted).toBe(0)
    expect(folders().map((one) => one.deleted)).toEqual([0, 0])
  })
  test('leave a note in a deleted folder that its own words brought back unseen', async () => {
    const id = await made('Plan.md', 'first\n')
    const { cursor } = await ops([op('mkdir', { id: 'f', parent: null, name: 'Folder' })])
    await one(op('move', { id, parent: 'f' }, cursor))
    await one(op('delete', { id }, (await feed()).cursor), other)
    const gone = (await feed()).cursor
    const put = await call(env, `/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { content: 'first\nmine\n', baseVersion: row(id).version },
    })
    expect(put.status, put.text).toBe(200)
    expect(row(id).deleted).toBe(0)
    expect(await one(op('delete', { id: 'f' }, gone))).toMatchObject({ refused: 'edited' })
    expect(row(id).deleted).toBe(0)
    expect(folders()[0]?.deleted).toBe(0)
    expect(await one(op('delete', { id: 'f' }, (await feed()).cursor))).toMatchObject({ ok: true })
  })
  test("refuse a delete that had not seen another device's restore, though its own came since", async () => {
    const { cursor } = await ops([
      op('create', { id: 'n', kind: 'note', parent: null, name: 'n.md' }),
      op('mkdir', { id: 'f', parent: null, name: 'Folder' }),
    ])
    await ops([op('delete', { id: 'n' }, cursor), op('delete', { id: 'f' }, cursor)], other)
    const gone = (await feed()).cursor
    await ops([op('restore', { id: 'n' }, gone), op('restore', { id: 'f' }, gone)], other)
    const results = (
      await ops([
        op('delete', { id: 'n' }, cursor),
        op('restore', { id: 'n' }, cursor),
        op('delete', { id: 'n' }, cursor),
        op('delete', { id: 'f' }, cursor),
        op('restore', { id: 'f' }, cursor),
        op('delete', { id: 'f' }, cursor),
      ])
    ).results
    expect([results[2], results[5]]).toMatchObject([{ refused: 'edited' }, { refused: 'edited' }])
    expect(row('n').deleted).toBe(0)
    expect(folders()[0]?.deleted).toBe(0)
    expect(await one(op('delete', { id: 'n' }, (await feed()).cursor))).toMatchObject({
      ok: true,
    })
  })
  test("refuse a delete that had not seen another device's words, though its own came since", async () => {
    const id = await made('Plan.md', 'first\n')
    const before = (await feed()).cursor
    for (const [as, content] of [
      [other, 'first\nsecond\n'],
      [token, 'first\nsecond\nmine\n'],
    ] as const) {
      const put = await call(env, `/v1/notes/${id}`, {
        method: 'PUT',
        token: as,
        body: { content, baseVersion: row(id).version },
      })
      expect(put.status, put.text).toBe(200)
    }
    expect(await one(op('delete', { id }, before))).toMatchObject({ refused: 'edited' })
    expect(row(id).deleted).toBe(0)
  })
  test('keep a position on the entry, through a rename, in the feed', async () => {
    const { cursor } = await ops([
      op('mkdir', { id: 'f', parent: null, name: 'Folder', pos: 'V' }),
      op('create', { id: 'a', kind: 'note', parent: null, name: 'A.md', pos: 'G' }),
      op('create', { id: 'b', kind: 'note', parent: null, name: 'B.md' }),
    ])
    expect(await one(op('place', { id: 'b', pos: 'K' }, cursor))).toMatchObject({ ok: true })
    await one(op('place', { id: 'a', pos: 'k' }, cursor), other)
    await one(op('rename', { id: 'a', name: 'Renamed.md' }, cursor))
    const page = await feed()
    expect(page.order).toBe(true)
    expect(page.index).toBe(true)
    const pos = Object.fromEntries(page.items.map((item) => [item.id, item.pos]))
    expect(pos).toMatchObject({ f: 'V', a: 'k', b: 'K' })
    const refused = await call(env, `/v2/spaces/${space}/ops`, {
      token,
      body: { ops: [op('place', { id: 'b', pos: 'bad-' }, cursor)] },
    })
    expect(refused.status).toBe(400)
  })
  test('delete a note another device only gave a new position, a row from before the marks too (lxorb/orden-issues#3033)', async () => {
    const { cursor } = await ops([
      op('create', { id: 'a', kind: 'note', parent: null, name: 'A.md' }),
      op('create', { id: 'b', kind: 'note', parent: null, name: 'B.md' }),
    ])
    env.db.prepare('update notes set changes_by = null, updated_by = null where id = ?').run('b')
    for (const id of ['a', 'b']) {
      expect(await one(op('place', { id, pos: 'K' }, cursor), other)).toMatchObject({ ok: true })
      expect(await one(op('delete', { id }, cursor))).toMatchObject({ ok: true })
      expect(row(id).deleted).toBe(1)
    }
  })
  test("keep an item's metadata on the entry, key by key, through a rename and a move", async () => {
    const { cursor } = await ops([
      op('mkdir', { id: 'f', parent: null, name: 'Folder' }),
      op('create', { id: 'a', kind: 'note', parent: null, name: 'A.md' }),
    ])
    expect(await one(op('meta', { id: 'a', meta: { icon: 'rocket', 'icon-color': 'red' } }, cursor))).toMatchObject({
      ok: true,
    })
    await one(op('meta', { id: 'a', meta: { cover: 'pics/sea.png', 'icon-color': null } }, cursor), other)
    await one(op('rename', { id: 'a', name: 'Renamed.md' }, cursor))
    await one(op('move', { id: 'a', parent: 'f' }, cursor))
    await one(op('meta', { id: 'f', meta: { icon: 'star' } }, cursor))
    const page = await feed()
    expect(page.meta).toBe(true)
    const meta = Object.fromEntries(page.items.map((item) => [item.id, item.meta]))
    expect(meta).toEqual({ f: { icon: 'star' }, a: { icon: 'rocket', cover: 'pics/sea.png' } })
    await one(op('meta', { id: 'a', meta: { icon: null, cover: null } }, cursor))
    expect((await feed()).items.find((item) => item.id === 'a')?.meta).toBeUndefined()
    for (const meta of [{ Icon: 'x' }, { icon: '' }, {}, { icon: 7 }]) {
      const refused = await call(env, `/v2/spaces/${space}/ops`, {
        token,
        body: { ops: [op('meta', { id: 'a', meta }, cursor)] },
      })
      expect(refused.status).toBe(400)
    }
  })
  test("count a picture an item's metadata shows as a picture the note uses", async () => {
    const { cursor } = await ops([op('create', { id: 'n', kind: 'note', parent: null, name: 'N.md' })])
    const hash = 'a'.repeat(64)
    await one(op('meta', { id: 'n', meta: { cover: `https://x.test/i/${hash}.png` } }, cursor))
    const pictures = () =>
      (
        env.db.prepare('select hash from note_pictures where note_id = ?').all('n') as {
          hash: string
        }[]
      ).map((one) => one.hash)
    expect(pictures()).toEqual([hash])
  })
  test("keep an item's metadata from a delete that had not seen it", async () => {
    const { cursor } = await ops([op('create', { id: 'n', kind: 'note', parent: null, name: 'N.md' })])
    await one(op('meta', { id: 'n', meta: { icon: 'rocket' } }, cursor), other)
    expect(await one(op('delete', { id: 'n' }, cursor))).toMatchObject({ refused: 'edited' })
  })
  test('keep a position only in the folder it was given in, unless a move says another', async () => {
    const { cursor } = await ops([
      op('mkdir', { id: 'f', parent: null, name: 'Folder' }),
      op('create', { id: 'n', kind: 'note', parent: null, name: 'N.md', pos: 'G' }),
    ])
    await one(op('move', { id: 'n', parent: 'f' }, cursor))
    expect((await feed()).items.find((item) => item.id === 'n')?.pos).toBeUndefined()
    await one(op('move', { id: 'n', parent: null, pos: 'h' }, cursor))
    expect((await feed()).items.find((item) => item.id === 'n')?.pos).toBe('h')
  })
  test('keep the path of five hundred notes current when their folder is renamed', async () => {
    const creates = Array.from({ length: 500 }, (_, at) =>
      op('create', {
        id: `n${String(at)}`,
        kind: 'note',
        parent: at % 2 ? 'sub' : 'big',
        name: `${String(at)}.md`,
      }),
    )
    await ops([
      op('mkdir', { id: 'big', parent: null, name: 'Big' }),
      op('mkdir', { id: 'sub', parent: 'big', name: 'Sub' }),
    ])
    for (let at = 0; at < creates.length; at += 200) await ops(creates.slice(at, at + 200))
    const since = (await call(env, `/v1/spaces/${space}/changes?since=0`, { token })).json.cursor
    await one(op('rename', { id: 'big', name: 'Huge' }))
    const paths = env.db.prepare("select path, seq from notes where space_id = ? and id like 'n%'").all(space) as {
      path: string
      seq: number
    }[]
    expect(paths).toHaveLength(500)
    expect(paths.every((one) => /^Huge\/(Sub\/)?\d+\.md$/.test(one.path))).toBe(true)
    expect(new Set(paths.map((one) => one.seq)).size).toBe(500)
    expect(env.widest().count).toBeLessThanOrEqual(100)
    const moved = await call(env, `/v1/spaces/${space}/changes?since=${String(since)}`, { token })
    expect(moved.json.notes).toHaveLength(500)
  })
  test('answer an op sent again after its answer was lost with the first answer', async () => {
    const batch = [
      op('create', { id: 'x', kind: 'note', parent: null, name: 'x.md' }),
      op('rename', { id: 'x', name: 'y.md' }),
    ]
    const first = await ops(batch)
    await one(op('rename', { id: 'x', name: 'z.md' }), other)
    const again = await ops(batch)
    expect(again.results).toEqual(first.results)
    expect(row('x').path).toBe('z.md')
    expect(env.db.prepare("select count(*) as n from notes where id = 'x'").get()).toEqual({ n: 1 })
  })
  test('refuse every op of somebody who may only read the space', async () => {
    const reader = await invited(env, token, space, 'reader@example.com', 'read')
    expect(await one(op('create', { id: 'r', kind: 'note', parent: null, name: 'r.md' }), reader)).toMatchObject({
      refused: 'role',
    })
  })
  test('answer somebody given one file of the space with nothing at all', async () => {
    const id = await made('Given.md')
    const given = await invited(env, token, space, 'given@example.com', 'write', id)
    const answer = await call(env, `/v2/spaces/${space}/ops`, {
      token: given,
      body: { ops: [op('delete', { id })] },
    })
    expect(answer.status).toBe(404)
    expect(row(id).deleted).toBe(0)
  })
  test('make a file only for bytes the account keeps', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
    const file = { kind: 'file', parent: null, name: 'picture.png', hash }
    expect(await one(op('create', { id: 'pic', ...file }))).toMatchObject({ refused: 'gone' })
    await call(env, `/v1/blobs/${hash}`, {
      method: 'PUT',
      token,
      raw: bytes,
      headers: { 'content-type': 'image/png' },
    })
    expect(await one(op('create', { id: 'pic', ...file }))).toMatchObject({ ok: true })
    expect(row('pic')).toMatchObject({ kind: 'file', hash, epoch: 0 })
    const v1 = await call(env, `/v1/spaces/${space}/changes?since=0`, { token })
    expect(v1.json.notes.map((one) => one.id)).not.toContain('pic')
    expect((await call(env, '/v1/notes/pic', { token })).status).toBe(404)
  })
  test('keep an online terminal out of what a v1 app reads', async () => {
    const result = await one(op('create', { id: 't', kind: 'term', parent: null, name: 'Build.term' }))
    expect(result).toMatchObject({ ok: true })
    const v1 = await call(env, `/v1/spaces/${space}/changes?since=0`, { token })
    expect(v1.json.notes.map((note) => note.id)).not.toContain('t')
    expect((await call(env, '/v1/notes/t', { method: 'DELETE', token })).status).toBe(404)
    expect(row('t').deleted).toBe(0)
  })
})
describe('the feed', () => {
  beforeEach(async () => {
    await prepare()
  })
  test('carries the tree and the words in one order', async () => {
    const { cursor } = await ops([
      op('mkdir', { id: 'f', parent: null, name: 'F' }),
      op('create', { id: 'n', kind: 'note', parent: 'f', name: 'n.md' }),
    ])
    const page = await feed()
    expect(page.items.map((item) => [item.id, item.kind, item.parent, item.name])).toEqual([
      ['f', 'folder', null, 'F'],
      ['n', 'note', 'f', 'n.md'],
    ])
    expect(page.cursor).toBe(cursor)
    expect(page.more).toBe(false)
    expect(page.items[1]).toMatchObject({ epoch: 1, docSeq: 0, deleted: false })
    await call(env, '/v1/notes/n', { method: 'PUT', token, body: { content: 'words\n' } })
    const next = await feed(cursor)
    expect(next.items.map((item) => item.id)).toEqual(['n'])
    expect(next.items[0]?.docSeq).toBe(next.items[0]?.seq)
  })
  test('names the device that asks the way its changes are named', async () => {
    await ops([op('mkdir', { id: 'f', parent: null, name: 'F' })])
    await ops([op('mkdir', { id: 'g', parent: null, name: 'G' })], other)
    const mine = await feed()
    const theirs = await feed(0, other)
    const by = (page: FeedPage, id: string) => page.items.find((item) => item.id === id)?.by
    expect(mine.device).toBe(by(mine, 'f'))
    expect(theirs.device).toBe(by(theirs, 'g'))
    expect(mine.device).not.toBe(theirs.device)
  })
  test('pages at a thousand', async () => {
    for (let at = 0; at < 1100; at += 200) {
      await ops(
        Array.from({ length: Math.min(200, 1100 - at) }, (_, one) =>
          op('create', {
            id: `p${String(at + one)}`,
            kind: 'note',
            parent: null,
            name: `${String(at + one)}.md`,
          }),
        ),
      )
    }
    const first = await feed()
    expect(first.items).toHaveLength(1000)
    expect(first.more).toBe(true)
    const second = await feed(first.cursor)
    expect(second.items).toHaveLength(100)
    expect(second.more).toBe(false)
  })
})
describe('an id that spells a path', () => {
  const send = (op: Record<string, unknown>) =>
    call(env, `/v2/spaces/${space}/ops`, {
      token,
      body: { ops: [{ op: `o-${String(op.id)}`, seen: 0, ...op }] },
    })
  test('makes nothing, and what is made under an id devices spell still is', async () => {
    const evil = { t: 'create', kind: 'note', parent: null, name: 'a.md' }
    expect((await send({ ...evil, id: '../../Private/AGENTS.md' })).status).toBe(400)
    expect((await send({ t: 'mkdir', id: 'a\\b', parent: null, name: 'A' })).status).toBe(400)
    expect((await send({ ...evil, id: '0f3a9c11aa22bb33cc44dd55ee66ff00' })).status).toBe(200)
  })
  test('held from before as a folder, nothing goes into it', async () => {
    const note = '0f3a9c11aa22bb33cc44dd55ee66ff00'
    await send({ t: 'create', kind: 'note', parent: null, name: 'a.md', id: note })
    await send({ t: 'mkdir', id: 'bad', parent: null, name: 'A' })
    env.db.prepare("update folders set id = '../../x' where id = 'bad'").run()
    const moved = await send({ t: 'move', id: note, parent: '../../x', op: 'moved' })
    expect(moved.status).toBe(200)
    expect((moved.json as unknown as OpsResponse).results[0]).toMatchObject({ refused: 'gone' })
    const { value } = await framed<FeedPage>(env, `/v2/spaces/${space}/feed`, token)
    expect(value.items.find((item) => item.id === note)?.parent).toBeNull()
  })
  test('held from before, and deleted, the feed says so to whoever took it in', async () => {
    await send({ t: 'create', kind: 'note', parent: null, name: 'b.md', id: 'bad' })
    env.db.prepare("update notes set id = '../../x', deleted = 1, deleted_at = 1 where id = 'bad'").run()
    const { value } = await framed<FeedPage>(env, `/v2/spaces/${space}/feed`, token)
    expect(value.items.map((item) => [item.id, item.deleted])).toEqual([['../../x', true]])
  })
  test('held from before, the feed does not hand it to a device', async () => {
    const id = '0f3a9c11aa22bb33cc44dd55ee66ff00'
    await send({ t: 'create', kind: 'note', parent: null, name: 'a.md', id })
    await send({ t: 'create', kind: 'note', parent: null, name: 'b.md', id: 'bad' })
    env.db.prepare("update notes set id = '../../x' where id = 'bad'").run()
    const { value } = await framed<FeedPage>(env, `/v2/spaces/${space}/feed`, token)
    expect(value.items.map((item) => item.id)).toEqual([id])
  })
})
