import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Op, OpsResponse } from '@orden/sync-core'
import { call, joined, signIn, type TestEnv, testEnv } from './harness'
import { live } from './sync2'

interface Row {
  id: string
  path: string
  deletedAt: number
  within?: string
}
interface Listing {
  notes: Row[]
  folders?: Row[]
  more?: boolean
  next?: string
}
let env: TestEnv
let token: string
let space: string
async function fresh() {
  env = testEnv()
  live(env)
  token = await signIn(env, 'kinds@example.com')
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Kinds' } })).json.space.id
  await call(env, `/v2/spaces/${space}/prepare`, { token, method: 'POST' })
}
beforeEach(fresh)
afterEach(() => env.close())
const SAW = Number.MAX_SAFE_INTEGER
let counter = 0
type Unsent = { [K in Op['t']]: Omit<Extract<Op, { t: K }>, 'op'> }[Op['t']]
async function ops(...list: Unsent[]): Promise<OpsResponse> {
  const body = { ops: list.map((one) => ({ ...one, op: `op-${String(++counter)}` })) }
  return (await call<OpsResponse>(env, `/v2/spaces/${space}/ops`, { token, body })).json
}
async function uploaded(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data)
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  await call(env, `/v2/blobs/${hash}`, { method: 'PUT', token, raw: data, headers: { 'content-type': 'image/png' } })
  return hash
}
const listing = async (after?: string, as = token) =>
  (await call<Listing>(env, `/v1/trash${after ? `?after=${encodeURIComponent(after)}` : ''}`, { token: as })).json
const DAY = 24 * 60 * 60 * 1000
const kept = (table: 'notes' | 'folders') =>
  (
    env.db
      .prepare(`select id from ${table} where space_id = ? and deleted = 1 and deleted_at is not null`)
      .all(space) as {
      id: string
    }[]
  )
    .map((one) => one.id)
    .sort()
const back = (table: 'notes' | 'folders') =>
  (env.db.prepare(`select id from ${table} where space_id = ? and deleted = 0`).all(space) as { id: string }[])
    .map((one) => one.id)
    .sort()
const live2 = (table: 'notes' | 'folders', id: string) =>
  (env.db.prepare(`select deleted from ${table} where id = ?`).get(id) as { deleted: number }).deleted === 0

describe('Recently deleted lists everything the account still keeps', () => {
  test('a note, a picture and a folder, the folder holding what went with it', async () => {
    const picture = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
    const hash = await uploaded(picture)
    await ops(
      { t: 'create', id: 'note1', kind: 'note', parent: null, name: 'Plan.md', seen: 0 },
      { t: 'create', id: 'pic1', kind: 'file', parent: null, name: 'Photo.png', hash, seen: 0 },
      { t: 'mkdir', id: 'dir1', parent: null, name: 'Trip', seen: 0 },
      { t: 'mkdir', id: 'dir2', parent: 'dir1', name: 'Day', seen: 0 },
      { t: 'create', id: 'inner', kind: 'note', parent: 'dir2', name: 'Inner.md', seen: 0 },
    )
    await ops(
      { t: 'delete', id: 'note1', seen: SAW },
      { t: 'delete', id: 'pic1', seen: SAW },
      { t: 'delete', id: 'dir1', seen: SAW },
    )
    const listed = await listing()
    expect(listed.notes.map((one) => [one.path, one.within])).toEqual(
      expect.arrayContaining([
        ['Plan.md', undefined],
        ['Photo.png', undefined],
        ['Trip/Day/Inner.md', 'dir2'],
      ]),
    )
    expect(listed.folders?.map((one) => [one.path, one.within])).toEqual(
      expect.arrayContaining([
        ['Trip', undefined],
        ['Trip/Day', 'dir1'],
      ]),
    )
  })
  test('a picture restored through the account comes back with its bytes', async () => {
    const hash = await uploaded(new TextEncoder().encode('the bytes of a picture'))
    await ops({ t: 'create', id: 'pic2', kind: 'file', parent: null, name: 'Back.png', hash, seen: 0 })
    await ops({ t: 'delete', id: 'pic2', seen: SAW })
    expect((await call(env, `/v2/files/${space}/pic2`, { token })).status).toBe(404)
    const back = await call(env, '/v1/trash/notes/pic2/restore', { method: 'POST', token })
    expect(back.status).toBe(200)
    const got = await call(env, `/v2/files/${space}/pic2`, { token })
    expect(got.status).toBe(200)
    expect(got.text).toBe('the bytes of a picture')
    expect((await listing()).notes).toEqual([])
  })
  test('a folder restored brings back what went with it, and not what went before it', async () => {
    await ops(
      { t: 'mkdir', id: 'dir3', parent: null, name: 'Work', seen: 0 },
      { t: 'create', id: 'early', kind: 'note', parent: 'dir3', name: 'Early.md', seen: 0 },
      { t: 'create', id: 'with', kind: 'note', parent: 'dir3', name: 'With.md', seen: 0 },
    )
    await ops({ t: 'delete', id: 'early', seen: SAW })
    await ops({ t: 'delete', id: 'dir3', seen: SAW })
    expect((await listing()).notes.find((one) => one.id === 'early')?.within).toBeUndefined()
    const back = await call(env, '/v1/trash/folders/dir3/restore', { method: 'POST', token })
    expect(back.json).toEqual({ folder: { id: 'dir3', spaceId: space, path: 'Work' } })
    expect([live2('folders', 'dir3'), live2('notes', 'with'), live2('notes', 'early')]).toEqual([true, true, false])
    const after = await listing()
    expect(after.folders).toEqual([])
    expect(after.notes.map((one) => [one.id, one.within])).toEqual([['early', undefined]])
  })
  test('a folder deleted forever takes what went with it, and leaves the list', async () => {
    await ops(
      { t: 'mkdir', id: 'dir4', parent: null, name: 'Old', seen: 0 },
      { t: 'create', id: 'gone1', kind: 'note', parent: 'dir4', name: 'Gone.md', seen: 0 },
      { t: 'create', id: 'kept', kind: 'note', parent: null, name: 'Kept.md', seen: 0 },
    )
    await ops({ t: 'delete', id: 'dir4', seen: SAW }, { t: 'delete', id: 'kept', seen: SAW })
    expect((await call(env, '/v1/trash/folders/dir4', { method: 'DELETE', token })).json).toEqual({
      ok: true,
      more: false,
    })
    const after = await listing()
    expect(after.folders).toEqual([])
    expect(after.notes.map((one) => one.id)).toEqual(['kept'])
    expect((await call(env, '/v1/trash/folders/dir4/restore', { method: 'POST', token })).status).toBe(404)
  })
})
const deletions: Record<string, { made: Unsent[]; steps: (Unsent | string)[]; root: string; along: string[] }> = {
  'with its folder, beside what went before': {
    made: [
      { t: 'mkdir', id: 'A', parent: null, name: 'A', seen: 0 },
      { t: 'mkdir', id: 'B', parent: 'A', name: 'B', seen: 0 },
      { t: 'create', id: 'a1', kind: 'note', parent: 'A', name: 'a1.md', seen: 0 },
      { t: 'create', id: 'b1', kind: 'note', parent: 'B', name: 'b1.md', seen: 0 },
      { t: 'create', id: 'a2', kind: 'note', parent: 'A', name: 'a2.md', seen: 0 },
      { t: 'mkdir', id: 'C', parent: 'A', name: 'C', seen: 0 },
      { t: 'create', id: 'c1', kind: 'note', parent: 'C', name: 'c1.md', seen: 0 },
    ],
    steps: [
      { t: 'delete', id: 'B', seen: SAW },
      { t: 'delete', id: 'a2', seen: SAW },
      { t: 'delete', id: 'A', seen: SAW },
    ],
    root: 'A',
    along: ['C', 'a1', 'c1'],
  },
  'from before its batch had a number': {
    made: [
      { t: 'mkdir', id: 'L', parent: null, name: 'L', seen: 0 },
      { t: 'create', id: 'l1', kind: 'note', parent: 'L', name: 'l1.md', seen: 0 },
    ],
    steps: [{ t: 'delete', id: 'L', seen: SAW }, 'unnumbered'],
    root: 'L',
    along: [],
  },
  'deleted again after one of its notes came back': {
    made: [
      { t: 'mkdir', id: 'R', parent: null, name: 'R', seen: 0 },
      { t: 'create', id: 'r1', kind: 'note', parent: 'R', name: 'r1.md', seen: 0 },
      { t: 'create', id: 'r2', kind: 'note', parent: 'R', name: 'r2.md', seen: 0 },
    ],
    steps: [{ t: 'delete', id: 'R', seen: SAW }, 'restore r1', { t: 'delete', id: 'R', seen: SAW }],
    root: 'R',
    along: ['r1'],
  },
}
async function deletedAs(made: Unsent[], steps: (Unsent | string)[]) {
  await ops(...made)
  for (const step of steps) {
    if (step === 'unnumbered') {
      env.db.prepare('update folders set deleted_in = null where space_id = ?').run(space)
      env.db.prepare('update notes set deleted_in = null where space_id = ?').run(space)
    } else if (typeof step === 'string') {
      await call(env, `/v1/trash/notes/${step.split(' ')[1] ?? ''}/restore`, { method: 'POST', token })
    } else await ops(step)
  }
}
describe('a folder in Recently deleted', () => {
  for (const [name, { made, steps, root, along }] of Object.entries(deletions)) {
    test(`deleted forever takes exactly what restoring it brings back: ${name}`, async () => {
      await deletedAs(made, steps)
      const before = { notes: kept('notes'), folders: kept('folders') }
      expect((await call(env, `/v1/trash/folders/${root}`, { method: 'DELETE', token })).status).toBe(200)
      const purged = [
        ...before.notes.filter((id) => !kept('notes').includes(id)),
        ...before.folders.filter((id) => !kept('folders').includes(id) && id !== root),
      ].sort()
      env.close()
      await fresh()
      await deletedAs(made, steps)
      const was = [...back('notes'), ...back('folders')]
      expect((await call(env, `/v1/trash/folders/${root}/restore`, { method: 'POST', token })).status).toBe(200)
      const returned = [...back('notes'), ...back('folders')].filter((id) => !was.includes(id) && id !== root).sort()
      expect(purged).toEqual(along)
      expect(returned).toEqual(along)
    })
  }
  test('is no one else’s to list, restore or delete', async () => {
    await ops(
      { t: 'mkdir', id: 'P', parent: null, name: 'P', seen: 0 },
      { t: 'create', id: 'p1', kind: 'note', parent: 'P', name: 'p1.md', seen: 0 },
    )
    await ops({ t: 'delete', id: 'P', seen: SAW })
    const others = [
      await joined(env, token, space, 'editor@example.com', 'write'),
      await joined(env, token, space, 'reader@example.com', 'read'),
      await signIn(env, 'stranger@example.com'),
    ]
    for (const as of others) {
      expect((await listing(undefined, as)).folders).toEqual([])
      expect((await call(env, '/v1/trash/folders/P/restore', { method: 'POST', token: as })).status).toBe(404)
      expect((await call(env, '/v1/trash/folders/P', { method: 'DELETE', token: as })).status).toBe(404)
    }
    expect([kept('folders'), kept('notes')]).toEqual([['P'], ['p1']])
  })
  test('is held 14 days, while a note the nightly sweep has not reached yet stays on its own', async () => {
    await ops(
      { t: 'mkdir', id: 'O', parent: null, name: 'O', seen: 0 },
      { t: 'create', id: 'o1', kind: 'note', parent: 'O', name: 'o1.md', seen: 0 },
      { t: 'create', id: 'o2', kind: 'note', parent: 'O', name: 'o2.md', seen: 0 },
    )
    await ops({ t: 'delete', id: 'O', seen: SAW })
    env.db.prepare('update folders set deleted_at = ? where deleted = 1').run(Date.now() - 15 * DAY)
    env.db.prepare('update notes set deleted_at = ? where deleted = 1').run(Date.now() - 15 * DAY)
    const listed = await listing()
    expect(listed.folders).toEqual([])
    expect(listed.notes.map((one) => [one.id, one.within]).sort()).toEqual([
      ['o1', undefined],
      ['o2', undefined],
    ])
    expect((await call(env, '/v1/trash/folders/O/restore', { method: 'POST', token })).status).toBe(404)
    expect((await call(env, '/v1/trash/folders/O', { method: 'DELETE', token })).status).toBe(404)
    expect((await call(env, '/v1/trash/notes/o1/restore', { method: 'POST', token })).status).toBe(200)
    expect((await call(env, '/v1/trash/notes/o2', { method: 'DELETE', token })).status).toBe(200)
    expect([back('notes'), kept('notes')]).toEqual([['o1'], []])
  })
  test('is the only folder a row goes back with', async () => {
    await ops(
      { t: 'mkdir', id: 'W', parent: null, name: 'W', seen: 0 },
      { t: 'create', id: 'w1', kind: 'note', parent: 'W', name: 'w1.md', seen: 0 },
      { t: 'mkdir', id: 'X', parent: null, name: 'X', seen: 0 },
      { t: 'create', id: 'x1', kind: 'note', parent: 'X', name: 'x1.md', seen: 0 },
    )
    await ops({ t: 'delete', id: 'W', seen: SAW }, { t: 'delete', id: 'X', seen: SAW })
    env.db.prepare("update folders set deleted_at = null where id = 'W'").run()
    env.db.prepare("update folders set deleted_at = ? where id = 'X'").run(Date.now() - 15 * DAY)
    const listed = await listing()
    expect(listed.folders).toEqual([])
    expect(listed.notes.map((one) => [one.id, one.within])).toEqual(
      expect.arrayContaining([
        ['w1', undefined],
        ['x1', undefined],
      ]),
    )
  })
  test('goes with Delete all', async () => {
    await ops(
      { t: 'mkdir', id: 'D', parent: null, name: 'D', seen: 0 },
      { t: 'create', id: 'd1', kind: 'note', parent: 'D', name: 'd1.md', seen: 0 },
    )
    await ops({ t: 'delete', id: 'D', seen: SAW })
    expect((await call(env, '/v1/trash', { method: 'DELETE', token })).status).toBe(200)
    expect(await listing()).toMatchObject({ notes: [], folders: [] })
    expect([kept('folders'), kept('notes')]).toEqual([[], []])
  })
  test('deleted forever reads only its own space', async () => {
    await ops(
      { t: 'mkdir', id: 'S', parent: null, name: 'S', seen: 0 },
      { t: 'create', id: 's1', kind: 'note', parent: 'S', name: 's1.md', seen: 0 },
    )
    await ops({ t: 'delete', id: 'S', seen: SAW })
    const asked: string[] = []
    const prepare = env.DB.prepare.bind(env.DB)
    env.DB.prepare = (query: string) => {
      asked.push(query)
      return prepare(query)
    }
    await call(env, '/v1/trash/folders/S', { method: 'DELETE', token })
    env.DB.prepare = prepare
    const plans = asked
      .filter((query) => /\b(notes|folders)\b/.test(query))
      .flatMap((query) =>
        (env.db.prepare(`explain query plan ${query}`).all() as { detail: string }[]).map((row) => row.detail),
      )
    expect(plans.length).toBeGreaterThan(0)
    expect(plans.filter((detail) => /SCAN (n|f|notes|folders)\b|notes_deleted_at|AUTOMATIC/.test(detail))).toEqual([])
  })
})
describe('Recently deleted past one page', () => {
  function deleted(count: number, at: (index: number) => number) {
    const notes = env.db.prepare(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, deleted_at, kind)
       values (?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    const folders = env.db.prepare(
      `insert into folders (id, space_id, name, name_key, seq, deleted, deleted_at, updated_at)
       values (?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    for (let index = 0; index < count; index++) {
      const id = `x${String(index).padStart(5, '0')}`
      if (index % 5 === 0) folders.run(id, space, id, id, index, at(index), at(index))
      else notes.run(id, space, `${id}.md`, index, at(index), at(index), index % 2 ? 'note' : 'file')
    }
  }
  async function walk(between?: (page: number) => void): Promise<string[]> {
    const seen: string[] = []
    let after: string | undefined
    for (let page = 0; page < 20; page++) {
      const one = await listing(after)
      expect(one.notes.length + (one.folders?.length ?? 0)).toBeLessThanOrEqual(500)
      seen.push(...one.notes.map((row) => row.id), ...(one.folders ?? []).map((row) => row.id))
      if (!one.next) return seen
      after = one.next
      between?.(page)
    }
    throw new Error('the listing never ended')
  }
  test('every item once, across pages, ties broken by id', async () => {
    const base = Date.now()
    deleted(1200, (index) => base - Math.floor(index / 7) * 1000)
    const seen = await walk()
    expect(seen).toHaveLength(1200)
    expect(new Set(seen).size).toBe(1200)
  })
  test('nothing twice and nothing missed while items come and go between pages', async () => {
    const base = Date.now() - 1000
    deleted(1200, (index) => base - index * 10)
    const gone = new Set<string>()
    const seen = await walk((page) => {
      const id = `x${String(page * 100 + 1).padStart(5, '0')}`
      env.db.prepare('update notes set deleted = 0, deleted_at = null where id = ?').run(id)
      gone.add(id)
      env.db
        .prepare(
          `insert into notes (id, space_id, path, seq, updated_at, deleted, deleted_at)
           values (?, ?, ?, 0, ?, 1, ?)`,
        )
        .run(`new${String(page)}`, space, `new${String(page)}.md`, Date.now(), Date.now())
    })
    expect(new Set(seen).size).toBe(seen.length)
    const stayed = Array.from({ length: 1200 }, (_, index) => `x${String(index).padStart(5, '0')}`)
    expect(stayed.filter((id) => !gone.has(id) && !seen.includes(id))).toEqual([])
  })
})
