import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { coalesce } from './outbox'
import { applyOp, nameKey, type TreeState, treeState } from './tree'
import type { Op } from './wire'

const create = (op: string, id: string, name: string, parent: string | null = null): Op => ({
  op,
  t: 'create',
  id,
  kind: 'note',
  parent,
  name,
  seen: 0,
})
const mkdir = (op: string, id: string, name: string, parent: string | null = null): Op => ({
  op,
  t: 'mkdir',
  id,
  parent,
  name,
  seen: 0,
})
const rename = (op: string, id: string, name: string): Op => ({
  op,
  t: 'rename',
  id,
  name,
  seen: 0,
})
const move = (op: string, id: string, parent: string | null): Op => ({
  op,
  t: 'move',
  id,
  parent,
  seen: 0,
})
const remove = (op: string, id: string): Op => ({ op, t: 'delete', id, seen: 0 })
describe('coalesce', () => {
  test('a folder renamed, moved or deleted before it is sent joins no other of its first name', () => {
    const made = { ...mkdir('1', 'f', 'Work'), mergeable: true } as Op
    const place: Op = { op: '2', t: 'place', id: 'f', pos: 'V', seen: 0 }
    const through = [move('3', 'n', 'f'), move('4', 'n', null)]
    for (const last of [rename('5', 'f', 'Taxes'), move('5', 'f', 'g'), remove('5', 'f')]) {
      const [first] = coalesce([made, place, ...through, last])
      expect(first).toMatchObject({ t: 'mkdir', id: 'f' })
      expect(first).not.toHaveProperty('mergeable')
    }
    expect(coalesce([made, place])[0]).toHaveProperty('mergeable', true)
  })
  test('a title typed letter by letter is one rename, the last', () => {
    const ops = [rename('1', 'n', 'P'), rename('2', 'n', 'Pl'), rename('3', 'n', 'Plan')]
    expect(coalesce(ops)).toEqual([rename('3', 'n', 'Plan')])
  })
  test('drags of one row within its folder are one place, the last (#1068)', () => {
    const place = (op: string, id: string, pos: string): Op => ({
      op,
      t: 'place',
      id,
      pos,
      seen: 0,
    })
    const ops = [place('1', 'n', 'G'), place('2', 'm', 'H'), place('3', 'n', 'K')]
    expect(coalesce(ops).map((one) => one.op)).toEqual(['2', '3'])
  })
  test('renames of one id with something else done to it between stay apart', () => {
    const ops = [rename('1', 'n', 'A'), move('2', 'n', 'f'), rename('3', 'n', 'B')]
    expect(coalesce(ops)).toEqual(ops)
  })
  test('renames of other ids in between do not stop the fold', () => {
    const ops = [rename('1', 'n', 'A'), rename('2', 'm', 'X'), rename('3', 'n', 'B')]
    expect(coalesce(ops)).toEqual([rename('2', 'm', 'X'), rename('3', 'n', 'B')])
  })
  test("a day's note renamed or moved before it went is made as a note of its own (#436)", () => {
    const day = (op: string): Op => ({
      op,
      t: 'create',
      id: 'd',
      kind: 'note',
      parent: null,
      name: '2026-09-30.md',
      seen: 0,
      mergeable: { text: '' },
    })
    const renamed = coalesce([day('1'), rename('2', 'd', 'café.md')])
    expect(renamed).toEqual([{ ...create('1', 'd', 'café.md') }])
    const moved = coalesce([mkdir('0', 'f', 'Work'), day('1'), move('2', 'd', 'f')])
    expect(moved).toEqual([mkdir('0', 'f', 'Work'), { ...create('1', 'd', '2026-09-30.md', 'f') }])
  })
  test('a change of case alone stays behind the create, which may join one of that name and carry it (lxorb/orden-issues#2113)', () => {
    const made = create('1', 'n', 'Plan.md')
    expect(coalesce([made, rename('2', 'n', 'plan.md')])).toEqual([made, rename('2', 'n', 'plan.md')])
    const moved = { ...move('2', 'n', null), name: 'PLAN.md' }
    expect(coalesce([made, moved, rename('3', 'n', 'Work.md')])).toEqual([made, moved, rename('3', 'n', 'Work.md')])
  })
  test('a rename or move of a note whose create has not gone folds into the create', () => {
    const ops = [
      mkdir('0', 'f', 'Work'),
      create('1', 'n', 'Untitled.md'),
      rename('2', 'n', 'Plan.md'),
      move('3', 'n', 'f'),
    ]
    expect(coalesce(ops)).toEqual([mkdir('0', 'f', 'Work'), create('1', 'n', 'Plan.md', 'f')])
  })
  test('a move into a folder made later waits for it', () => {
    const ops = [create('1', 'n', 'Plan.md'), mkdir('2', 'f', 'Work'), move('3', 'n', 'f')]
    expect(coalesce(ops)).toEqual(ops)
  })
  test('a create and a delete of one id cancel, with everything between', () => {
    const ops = [create('1', 'n', 'Untitled.md'), rename('2', 'n', 'Plan.md'), remove('3', 'n')]
    expect(coalesce(ops)).toEqual([])
  })
  test('a folder made and deleted takes what was made in it; what was moved in is deleted', () => {
    const ops = [
      mkdir('1', 'f', 'Tmp'),
      create('2', 'n', 'Inside.md', 'f'),
      move('3', 'old', 'f'),
      create('4', 'kept', 'Kept.md'),
      remove('5', 'f'),
    ]
    expect(coalesce(ops)).toEqual([create('4', 'kept', 'Kept.md'), remove('5.0', 'old')])
  })
  test('what was moved into a folder made and deleted keeps the seen of its own earlier delete (lxorb/orden-issues#2065)', () => {
    const ops: Op[] = [
      mkdir('1', 'f', 'Tmp'),
      move('2', 'old', 'f'),
      { op: '3', t: 'delete', id: 'old', seen: 1 },
      { op: '4', t: 'delete', id: 'f', seen: 6 },
    ]
    expect(coalesce(ops)).toEqual([{ op: '4.0', t: 'delete', id: 'old', seen: 1 }])
  })
  test('what a restore in the queue brings back is not folded away, before it or after it (#1068)', () => {
    const restore = (op: string, id: string): Op => ({ op, t: 'restore', id, seen: 0 })
    const inner = [
      mkdir('1', 'f', 'Old'),
      create('2', 'n', 'Plan.md', 'f'),
      mkdir('3', 'w', 'work', 'f'),
      remove('4', 'w'),
      remove('5', 'f'),
      restore('6', 'w'),
    ]
    expect(coalesce(inner)).toEqual(inner)
    const again = [mkdir('1', 'f', 'Old'), remove('2', 'f'), restore('3', 'f'), remove('4', 'f')]
    expect(coalesce(again)).toEqual(again)
  })
  test('a note made and deleted in a deleted folder stays, so the folder it brought back stays (lxorb/orden-issues#2116)', () => {
    const inBin = [create('1', 'n', 'Plan.md', 'f'), remove('2', 'n')]
    expect(coalesce(inBin, (id) => id === 'f')).toEqual(inBin)
    const made = [mkdir('1', 'f', 'Work', 'h'), remove('2', 'f')]
    expect(coalesce(made, (id) => id === 'h')).toEqual(made)
    const under = [remove('1', 'g'), create('2', 'n', 'Plan.md', 'h'), remove('3', 'n')]
    expect(coalesce(under, () => false)).toEqual(under)
    expect(coalesce(inBin, () => false)).toEqual([])
  })
  test('a delete of something the account already has stays', () => {
    const ops = [rename('1', 'n', 'A'), remove('2', 'n')]
    expect(coalesce(ops)).toEqual(ops)
  })
  test('does not change what it was handed', () => {
    const ops = [create('1', 'n', 'A.md'), rename('2', 'n', 'B.md')]
    const copy = structuredClone(ops)
    coalesce(ops)
    expect(ops).toEqual(copy)
  })
})
type Choice =
  | { t: 'mkdir' | 'create'; parent: number; name: number }
  | { t: 'rename'; id: number; name: number }
  | { t: 'move'; id: number; parent: number }
  | { t: 'delete'; id: number }
  | { t: 'restore'; id: number }
const NAMES = ['A.md', 'a.md', 'B.md', 'Work', 'Plan.md']
const choice: fc.Arbitrary<Choice> = fc.oneof(
  fc.record({
    t: fc.constantFrom('mkdir' as const, 'create' as const),
    parent: fc.nat(),
    name: fc.nat(),
  }),
  fc.record({ t: fc.constant('rename' as const), id: fc.nat(), name: fc.nat() }),
  fc.record({ t: fc.constant('move' as const), id: fc.nat(), parent: fc.nat() }),
  fc.record({ t: fc.constant('delete' as const), id: fc.nat() }),
  fc.record({ t: fc.constant('restore' as const), id: fc.nat() }),
)
function made(start: TreeState, choices: readonly Choice[]): Op[] {
  const state = structuredClone(start)
  const ops: Op[] = []
  let fresh = 0
  const context = { role: 'owner' as const, device: 'me' }
  for (const [index, one] of choices.entries()) {
    const live = [...state.entries.values()].filter((entry) => !entry.deleted)
    const folders = [null, ...live.filter((entry) => entry.kind === 'folder').map((entry) => entry.id)]
    const places = [
      ...folders,
      ...[...state.entries.values()].filter((e) => e.deleted && e.kind === 'folder').map((e) => e.id),
    ]
    const pick = <T>(list: readonly T[], at: number): T | undefined => list[at % Math.max(1, list.length)]
    const op = `o${String(index)}`
    const name = NAMES[('name' in one ? one.name : 0) % NAMES.length] ?? 'A.md'
    let next: Op | null = null
    if (!('id' in one)) {
      fresh += 1
      const id = `x${String(fresh)}`
      const parent = pick(places, one.parent) ?? null
      next =
        one.t === 'mkdir'
          ? { op, t: 'mkdir', id, parent, name: name.replace('.md', ''), seen: state.cursor }
          : { op, t: 'create', id, kind: 'note', parent, name, seen: state.cursor }
    } else if (one.t === 'restore') {
      const target = pick(
        [...state.entries.values()].filter((entry) => entry.deleted),
        one.id,
      )
      if (target) next = { op, t: 'restore', id: target.id, seen: state.cursor }
    } else {
      const target = pick(live, one.id)
      if (!target) continue
      if (one.t === 'rename') next = { op, t: 'rename', id: target.id, name, seen: state.cursor }
      if (one.t === 'delete') next = { op, t: 'delete', id: target.id, seen: state.cursor }
      if (one.t === 'move') {
        next = {
          op,
          t: 'move',
          id: target.id,
          parent: pick(folders, one.parent) ?? null,
          seen: state.cursor,
        }
      }
    }
    if (!next) continue
    const result = applyOp(state, next, context)
    if ('ok' in result) ops.push(next)
  }
  return ops
}
function shape(state: TreeState) {
  const alive = [...state.entries.values()]
    .filter((entry) => !entry.deleted)
    .map((entry) => `${entry.id}@${entry.parent ?? ''}`)
    .sort()
  const keys = [...state.entries.values()]
    .filter((entry) => !entry.deleted)
    .map((entry) => `${entry.parent ?? ''}/${nameKey(entry.name).replace(/( \d+)+(?=\.[^.]*$|$)/, '')}`)
    .sort()
  return { alive, keys }
}
function replay(start: TreeState, ops: readonly Op[]): TreeState {
  const state = structuredClone(start)
  for (const op of ops) applyOp(state, op, { role: 'owner', device: 'me' })
  return state
}
test('a new folder moved into one whose unsent delete the account will refuse is not made there before that delete', () => {
  const ops: Op[] = [
    { op: '1', t: 'mkdir', id: 'x', parent: null, name: 'New', seen: 1 },
    { op: '2', t: 'delete', id: 'f', seen: 1 },
    { op: '3', t: 'move', id: 'x', parent: 'f', seen: 2 },
  ]
  const start = treeState([
    { id: 'f', kind: 'folder', parent: null, name: 'Renamed', deleted: false, seq: 2, docSeq: 0, by: 'other' },
  ])
  const state = replay(start, coalesce(ops))
  expect(state.entries.get('x')).toMatchObject({ parent: 'f', deleted: false })
})
describe('coalesce property', () => {
  test("property: coalesced or not, one device's ops leave the same tree, in fewer ops, also where it makes things in a deleted folder (lxorb/orden-issues#2116)", () => {
    const start = treeState()
    applyOp(start, { op: 's1', t: 'mkdir', id: 'f', parent: null, name: 'Folder', seen: 0 }, { role: 'owner' })
    applyOp(start, { op: 's3', t: 'mkdir', id: 'g', parent: null, name: 'Old', seen: 0 }, { role: 'owner' })
    applyOp(start, { op: 's4', t: 'mkdir', id: 'h', parent: 'g', name: 'Inner', seen: 0 }, { role: 'owner' })
    applyOp(start, { op: 's5', t: 'delete', id: 'g', seen: 4 }, { role: 'owner' })
    applyOp(
      start,
      { op: 's2', t: 'create', id: 'n', kind: 'note', parent: null, name: 'Note.md', seen: 0 },
      { role: 'owner' },
    )
    start.done.clear()
    fc.assert(
      fc.property(fc.array(choice, { maxLength: 30 }), (choices) => {
        const ops = made(start, choices)
        const folded = coalesce(ops, (id) => start.entries.get(id)?.deleted === true)
        expect(folded.length).toBeLessThanOrEqual(ops.length)
        expect(shape(replay(start, folded))).toEqual(shape(replay(start, ops)))
        for (const one of folded) {
          const own = ops.filter((raw) => raw.t === 'delete' && raw.id === one.id).at(-1)
          if (one.t === 'delete' && own) expect(one.seen).toBeLessThanOrEqual(own.seen)
        }
      }),
      { numRuns: 2000 },
    )
  })
})
