import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { hash32, kindOfName, type Op, type OpContext, type TreeEntry } from '@orden/sync-core'
import { type ByPath, creatingAt, movingTo } from '../src/sync-server-engine/src/sync2/ops'
import { changeTree, reachOf, readReach, readTree, type Tree } from '../src/sync-server-engine/src/sync2/tree'
import { call, signIn, type TestEnv, testEnv } from './harness'
import { live } from './sync2'

let env: TestEnv
let space: string
beforeEach(async () => {
  env = testEnv()
  live(env)
  const token = await signIn(env, 'reach@example.com')
  space = (await call(env, '/v1/spaces', { token, body: { name: 'Reach' } })).json.space.id
})
afterEach(() => env.close())
const PAPERS = ['x.pdf', 'X.pdf', 'x.pdf.highlights.json', 'x 2.pdf']
const NAMES = ['a.md', 'A.md', 'a 2.md', 'b.md', 'Plan.md', 'x/y.md', `${'l'.repeat(250)}.md`, ...PAPERS]
const FOLDERS = ['F', 'f', 'G', 'F 2', 'Ω', 'd'.repeat(253)]
class Dice {
  private at = 0
  constructor(private readonly seed: number) {}
  next(below: number): number {
    this.at += 1
    return hash32(`${String(this.seed)}:${String(this.at)}`) % below
  }
  pick<T>(from: readonly T[]): T {
    return from[this.next(from.length)] as T
  }
}
let made = 0
const fresh = (what: string) => `${what}-${String((made += 1))}`
function anOp(dice: Dice, entries: readonly TreeEntry[], cursor: number): Op {
  const folders = entries.filter((one) => one.kind === 'folder')
  const some = () => dice.pick(entries).id
  const place = () => (folders.length && dice.next(3) ? dice.pick(folders).id : null)
  const seen = dice.pick([0, cursor, Number.MAX_SAFE_INTEGER])
  const op = fresh('op')
  const roll = entries.length < 4 ? dice.next(2) : dice.next(9)
  if (roll === 0) {
    const name = dice.pick(NAMES)
    return { op, t: 'create', id: fresh('n'), kind: kindOfName(name), parent: place(), name, seen }
  }
  if (roll === 1) {
    const made: Op = { op, t: 'mkdir', id: fresh('f'), parent: place(), name: dice.pick(FOLDERS), seen }
    return dice.next(2) ? { ...made, mergeable: true } : made
  }
  if (roll === 2) return { op, t: 'rename', id: some(), name: dice.pick([...NAMES, ...FOLDERS]), seen }
  if (roll === 3 || roll === 4) {
    return dice.next(2)
      ? { op, t: 'move', id: some(), parent: place(), seen }
      : { op, t: 'move', id: some(), parent: place(), name: dice.pick(NAMES), seen }
  }
  if (roll === 5 || roll === 6) return { op, t: 'delete', id: some(), seen }
  if (roll === 7) return { op, t: 'restore', id: some(), seen }
  return { op, t: 'place', id: some(), pos: dice.pick(['a', 'b', 'c']), seen }
}
function changed(before: Tree, after: Tree): Map<string, string> {
  const out = new Map<string, string>()
  for (const entry of after.state.entries.values()) {
    const said = JSON.stringify({ ...entry, path: after.pathOf(entry.id) })
    const was = before.state.entries.get(entry.id)
    const had = was ? JSON.stringify({ ...was, path: before.pathOf(entry.id) }) : null
    if (said !== had) out.set(entry.id, said)
  }
  return out
}
function paths(): Map<string, string> {
  const rows = env.db.prepare('select id, path from notes where space_id = ? and deleted = 0').all(space) as {
    id: string
    path: string
  }[]
  return new Map(rows.map((row) => [row.id, row.path]))
}
async function oneStep(ops: readonly Op[], device: string | undefined) {
  const context: OpContext = { role: 'write', ...(device === undefined ? {} : { device }) }
  const base = await readTree(env, space, device)
  const whole = await readTree(env, space, device)
  const part = await readReach(env, space, device, reachOf(ops))
  const op = JSON.stringify(ops)
  for (const one of ops) expect(part.apply(one, context), op).toEqual(whole.apply(one, context))
  whole.statements(env)
  part.statements(env)
  const wholeChanged = changed(base, whole)
  const partChanged = changed(base, part)
  expect(JSON.stringify([...partChanged].sort(), null, 1), op).toBe(JSON.stringify([...wholeChanged].sort(), null, 1))
  expect(part.state.cursor).toBe(whole.state.cursor)
  await changeTree(
    env,
    space,
    device,
    (tree) => ops.map((one) => tree.apply(one, context)),
    ops.map((one) => one.op),
    reachOf(ops),
  )
  const stored = await readTree(env, space, device)
  for (const [id, entry] of whole.state.entries) {
    const kept = stored.state.entries.get(id)
    expect(kept && { ...kept }, id).toEqual({ ...entry })
  }
  const written = paths()
  for (const [id, path] of written) expect(path, id).toBe(whole.pathOf(id))
}
describe('a tree op that reads only what it reaches', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 17, 26]) {
    test(`changes the space exactly as one that reads the whole space (seed ${String(seed)})`, async () => {
      const dice = new Dice(seed)
      for (let step = 0; step < 60; step++) {
        const tree = await readTree(env, space)
        const entries = [...tree.state.entries.values()]
        const ops: Op[] = []
        for (let count = dice.next(4); count >= 0; count--) {
          const op = anOp(dice, entries, tree.state.cursor)
          ops.push(op)
          if (op.t === 'mkdir') entries.push({ ...op, kind: 'folder', deleted: false, seq: 0, docSeq: 0 })
        }
        await oneStep(ops, dice.pick(['d1', 'd2', undefined]))
      }
    })
  }
  test('reads a few rows of a large space for one rename', async () => {
    const context: OpContext = { role: 'write', device: 'd1' }
    const ops: Op[] = []
    for (let at = 0; at < 300; at++) {
      ops.push({
        op: fresh('op'),
        t: 'create',
        id: `bulk-${String(at)}`,
        kind: 'note',
        parent: null,
        name: `n${String(at)}.md`,
        seen: 0,
      })
    }
    await changeTree(env, space, 'd1', (tree) => ops.map((op) => tree.apply(op, context)), [], reachOf(ops))
    const rename: Op = {
      op: fresh('op'),
      t: 'rename',
      id: 'bulk-7',
      name: 'n70.md',
      seen: Number.MAX_SAFE_INTEGER,
    }
    const part = await readReach(env, space, 'd1', reachOf([rename]))
    expect(part.state.entries.size).toBeLessThan(20)
    expect(part.apply(rename, context)).toMatchObject({ ok: true, name: 'n70 2.md' })
  })
})
test('a note moved out unaware stays though the folder whose delete took it is no longer above it', async () => {
  const make = { kind: 'note', parent: 'g', seen: 0 } as const
  await oneStep(
    [
      { op: '1', t: 'mkdir', id: 'f', parent: null, name: 'F', seen: 0 },
      { op: '2', t: 'mkdir', id: 'g', parent: 'f', name: 'G', seen: 0 },
      { op: '3', t: 'create', id: 'x', name: 'x.md', ...make },
    ],
    'd1',
  )
  const { cursor: seen } = (await readTree(env, space)).state
  await oneStep([{ op: '4', t: 'create', id: 'y', name: 'y.md', ...make }], 'd3')
  await oneStep([{ op: '5', t: 'delete', id: 'f', seen }], 'd1')
  await oneStep([{ op: '6', t: 'move', id: 'g', parent: null, seen: seen + 9 }], 'd1')
  await oneStep([{ op: '7', t: 'move', id: 'x', parent: null, seen }], 'd2')
  expect((await readTree(env, space)).entry('x')).toMatchObject({ deleted: false, parent: null })
})
test('ops in a folder that joins one of its name reach what that folder holds', async () => {
  const made = (device: string) => {
    const context: OpContext = { role: 'write', device }
    const ops: Op[] = [
      { op: `${device}-1`, t: 'mkdir', id: `old-${device}`, parent: null, name: 'Old', seen: 0, mergeable: true },
      {
        op: `${device}-2`,
        t: 'mkdir',
        id: `work-${device}`,
        parent: `old-${device}`,
        name: 'Work',
        seen: 0,
        mergeable: true,
      },
      {
        op: `${device}-3`,
        t: 'create',
        id: `plan-${device}`,
        kind: 'note',
        parent: `work-${device}`,
        name: 'Plan.md',
        seen: 0,
      },
      { op: `${device}-4`, t: 'mkdir', id: `more-${device}`, parent: `old-${device}`, name: 'work', seen: 0 },
    ]
    return changeTree(env, space, device, (tree) => ops.map((op) => tree.apply(op, context)), [], reachOf(ops))
  }
  await made('d1')
  expect((await made('d2')).value).toEqual([
    { op: 'd2-1', merged: 'old-d1' },
    { op: 'd2-2', merged: 'work-d1' },
    { op: 'd2-3', ok: true, id: 'plan-d2', parent: 'work-d1', name: 'Plan 2.md' },
    { op: 'd2-4', ok: true, id: 'more-d2', parent: 'old-d1', name: 'work 3' },
  ])
})
test('a name the read of a few rows missed is settled against the whole space, not answered with an error', async () => {
  const context: OpContext = { role: 'write', device: 'd1' }
  const make = (id: string): Op => ({ op: id, t: 'create', id, kind: 'note', parent: null, name: 'Plan.md', seen: 0 })
  const blind = { ids: [], touched: [], under: [] }
  await changeTree(env, space, 'd1', (tree) => tree.apply(make('a'), context), [], blind)
  const { value } = await changeTree(env, space, 'd1', (tree) => tree.apply(make('b'), context), [], blind)
  expect(value).toEqual({ op: 'b', ok: true, id: 'b', parent: null, name: 'Plan 2.md' })
})
const SEGMENTS = ['F', 'f', 'G', 'F 2', 'Ω', 'ω', 'Plan.md']
function aPath(dice: Dice): string {
  const folders = Array.from({ length: dice.next(3) }, () => dice.pick(SEGMENTS))
  return [...folders, dice.pick(NAMES.filter((one) => !one.includes('/')))].join('/')
}
function counter(step: number) {
  let at = 0
  return () => `p${String(step)}-${String((at += 1))}`
}
async function byPathStep<T>(step: number, made: ByPath<T>, device: string | undefined) {
  const base = await readTree(env, space, device)
  const whole = await readTree(env, space, device)
  const part = await readReach(env, space, device, made.reach)
  expect(made.work(part, counter(step))).toEqual(made.work(whole, counter(step)))
  whole.statements(env)
  part.statements(env)
  expect(JSON.stringify([...changed(base, part)].sort(), null, 1)).toBe(
    JSON.stringify([...changed(base, whole)].sort(), null, 1),
  )
  await changeTree(env, space, device, (tree) => made.work(tree, counter(step)), [], made.reach)
  const stored = await readTree(env, space, device)
  for (const [id, entry] of whole.state.entries) {
    const kept = stored.state.entries.get(id)
    expect(kept && { ...kept }, id).toEqual({ ...entry })
  }
  for (const [id, path] of paths()) expect(path, id).toBe(whole.pathOf(id))
}
const CONTENT = { hash: 'a'.repeat(64), size: 1, front: null, epoch: 1, epochBase: 'a'.repeat(64) }
describe('a note made or moved by its path, reading only what the path reaches', () => {
  for (const seed of [1, 2, 3, 4]) {
    test(`changes the space exactly as one that reads the whole space (seed ${String(seed)})`, async () => {
      const dice = new Dice(seed + 100)
      for (let step = 0; step < 50; step++) {
        const device = dice.pick(['d1', 'd2', undefined])
        const tree = await readTree(env, space)
        const entries = [...tree.state.entries.values()]
        const notes = entries.filter((one) => one.kind !== 'folder' && !one.deleted)
        const roll = dice.next(4)
        if (roll === 0) {
          await oneStep([anOp(dice, entries, tree.state.cursor)], device)
        } else if (roll === 1 && notes.length) {
          await byPathStep(step, movingTo(dice.pick(notes).id, aPath(dice), device), device)
        } else {
          await byPathStep(step, creatingAt(aPath(dice), device, CONTENT), device)
        }
      }
    })
  }
  test('reads a few rows of a large space to make a note in a folder', async () => {
    const context: OpContext = { role: 'write', device: 'd1' }
    const ops: Op[] = [{ op: fresh('op'), t: 'mkdir', id: 'deep', parent: null, name: 'Deep', seen: 0 }]
    for (let at = 0; at < 300; at++) {
      ops.push({
        op: fresh('op'),
        t: 'create',
        id: `bulk-${String(at)}`,
        kind: 'note',
        parent: at % 2 ? 'deep' : null,
        name: `n${String(at)}.md`,
        seen: 0,
      })
    }
    await changeTree(env, space, 'd1', (tree) => ops.map((op) => tree.apply(op, context)), [], reachOf(ops))
    const making = creatingAt('Deep/n7.md', 'd1', CONTENT)
    const part = await readReach(env, space, 'd1', making.reach)
    expect(part.state.entries.size).toBeLessThan(20)
    expect(making.work(part)).toEqual({ taken: 'bulk-7' })
    const moving = movingTo('bulk-8', 'Deep/n71.md', 'd1')
    const moved = await readReach(env, space, 'd1', moving.reach)
    expect(moved.state.entries.size).toBeLessThan(20)
    expect(moving.work(moved)).toBe('Deep/n71 2.md')
  })
})
test('an op looks its names and ids up by index, not by reading the whole space each time', async () => {
  const seen: string[] = []
  const db = env.DB as unknown as { prepare: (sql: string) => unknown }
  const prepare = db.prepare.bind(db)
  db.prepare = (sql: string) => {
    seen.push(sql)
    return prepare(sql)
  }
  const ops = ['a', 'b'].map((id): Op => ({ op: id, t: 'create', id, kind: 'note', parent: 'f', name: id, seen: 0 }))
  await readReach(env, space, undefined, reachOf(ops))
  const whole = seen.filter((sql) =>
    (env.db.prepare(`explain query plan ${sql}`).all() as { detail: string }[]).some(({ detail }) =>
      /^SCAN (notes|folders)|(notes|folders)_space_seq/.test(detail),
    ),
  )
  expect(whole).toEqual([expect.stringContaining('as unmarked')])
  expect(seen.filter((sql) => sql.includes('name_key'))).not.toEqual([])
})
test('an op reaches every live name that starts like its own, whatever the letters', async () => {
  const long = 'l'.repeat(250)
  const add = env.db.prepare(
    `insert into notes (id, space_id, path, name, name_key, seq, updated_at, deleted, size, hash, kind)
     values (?1, ?2, ?1, ?1, ?3, ?4, 1, ?5, 1, 'h', 'note')`,
  )
  const names = [
    'ä',
    'ä 2.md',
    'äz',
    'a',
    'b',
    '😀',
    '😀 2.md',
    '😀\u{10ffff}',
    '😁',
    '100%',
    '100% 2.md',
    '1000',
    '100',
    '%',
    '_',
  ]
  names.forEach((name, at) => add.run(name, space, name, at + 1, 0))
  add.run('ä gone', space, 'ä gone', 100, 1)
  const reached = async (name: string) => {
    const op: Op = { op: 'o', t: 'create', id: 'new', kind: 'note', parent: null, name, seen: 0 }
    return [...(await readReach(env, space, undefined, reachOf([op]))).state.entries.keys()].sort()
  }
  expect(await reached('Ä.md')).toEqual(['ä', 'ä 2.md', 'äz'].sort())
  expect(await reached('😀.md')).toEqual(['😀', '😀 2.md', '😀\u{10ffff}'].sort())
  expect(await reached('100%.md')).toEqual(['100%', '100% 2.md'].sort())
  expect(await reached('%')).toEqual(['%'])
  expect(await reached('_')).toEqual(['_'])
  expect(await reached(long)).toEqual([...names].sort())
})
