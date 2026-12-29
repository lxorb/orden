import { describe, expect, test } from 'vitest'
import { linearly } from '../../../scripts/growth'
import { applyOp, contentChanged, kindOfName, nameKey, type OpContext, type TreeState, treeState } from './tree'
import type { Op } from './wire'

const OWNER = { role: 'owner' as const, device: 'laptop' }
const PHONE = { role: 'owner' as const, device: 'phone' }
let counter = 0
function opId(): string {
  counter += 1
  return `op${String(counter)}`
}
function mkdir(state: TreeState, id: string, name: string, parent: string | null = null) {
  return applyOp(state, { op: opId(), t: 'mkdir', id, parent, name, seen: state.cursor }, OWNER)
}
function create(state: TreeState, id: string, name: string, parent: string | null = null) {
  return applyOp(state, { op: opId(), t: 'create', id, kind: 'note', parent, name, seen: state.cursor }, OWNER)
}
describe('tree', () => {
  test('a name already numbered is counted on, never numbered again (#1630)', () => {
    const state = treeState()
    create(state, 'a', 'App.application')
    create(state, 'b', 'App 2.application')
    const third = create(state, 'c', 'App 2.application')
    expect('name' in third ? third.name : '').toBe('App 3.application')
    mkdir(state, 'f', 'Work')
    mkdir(state, 'g', 'Work 2')
    const folder = mkdir(state, 'h', 'Work 2')
    expect('name' in folder ? folder.name : '').toBe('Work 3')
    const seen = state.cursor
    applyOp(state, { op: opId(), t: 'rename', id: 'b', name: 'App 2.application', seen }, OWNER)
    expect(state.entries.get('b')?.name).toBe('App 2.application')
  })
  test('the number of a name that is taken still leaves a name', () => {
    const state = treeState()
    const long = `${'x'.repeat(252)}.md`
    create(state, 'n1', long)
    const second = create(state, 'n2', long)
    const name = 'name' in second ? second.name : ''
    expect(name.length).toBeLessThanOrEqual(255)
    expect(name).not.toBe(long)
    expect(name.endsWith('.md')).toBe(true)
    const third = create(state, 'n3', long)
    expect('name' in third && third.name.length <= 255).toBe(true)
    expect(state.entries.get('n3')?.name).not.toBe(name)
    const folder = 'y'.repeat(255)
    mkdir(state, 'f1', folder)
    const again = mkdir(state, 'f2', folder)
    expect('name' in again && again.name.length <= 255).toBe(true)
    expect('name' in again && again.name).not.toBe(folder)
    const emoji = `${'😀'.repeat(127)}.md`
    create(state, 'n4', emoji)
    const cut = create(state, 'n5', emoji)
    expect('name' in cut && cut.name.length <= 255).toBe(true)
    expect('name' in cut && /[\uD800-\uDBFF]\./.test(cut.name)).toBe(false)
  })
  test('a folder of many takes each new name in time that grows with the folder, not its square', () => {
    linearly((size) => {
      const state = treeState()
      for (let at = 0; at < size; at++) create(state, `n${String(at)}`, `Note ${String(at)}.md`)
      return state
    }, 2000)
  })
  test('a name is one name in any case and any form of its letters, and numbered before its extension', () => {
    expect(nameKey('Café.md')).toBe(nameKey('cafe\u0301.MD'))
    const state = treeState()
    create(state, 'a', 'Untitled.md')
    expect(create(state, 'b', 'untitled.md')).toMatchObject({ ok: true, id: 'b', name: 'untitled 2.md' })
    mkdir(state, 'f', 'v1.2')
    expect(mkdir(state, 'g', 'v1.2')).toMatchObject({ name: 'v1.2 2' })
  })
  test('a mergeable create onto a live note of that name is merged, and changes nothing', () => {
    const state = treeState()
    create(state, 'day', '2026-09-30.md')
    const cursor = state.cursor
    const made = { op: opId(), t: 'create', id: 'mine', kind: 'note', parent: null, name: '2026-09-30.md' } as const
    const result = applyOp(state, { ...made, mergeable: { text: '' }, seen: 0 }, PHONE)
    expect(result).toEqual({ op: expect.any(String), merged: 'day' })
    expect(state.entries.has('mine')).toBe(false)
    expect(state.cursor).toBe(cursor)
  })
  test('a flagged folder onto a live folder of that name is merged, and changes nothing (#2254)', () => {
    const state = treeState()
    mkdir(state, 'f', 'Work')
    const cursor = state.cursor
    const op: Op = { op: opId(), t: 'mkdir', id: 'g', parent: null, name: 'work', mergeable: true, seen: 0 }
    expect(applyOp(state, op, PHONE)).toEqual({ op: op.op, merged: 'f' })
    expect(state.entries.has('g')).toBe(false)
    expect(state.cursor).toBe(cursor)
    expect(applyOp(state, op, PHONE)).toEqual({ op: op.op, merged: 'f' })
    expect(create(state, 'n', 'Plan.md', 'g')).toMatchObject({ ok: true, parent: 'f' })
  })
  test('an id folded away and later made for real is its own folder again (#2254)', () => {
    const state = treeState()
    mkdir(state, 'f', 'Work')
    applyOp(state, { op: opId(), t: 'mkdir', id: 'g', parent: null, name: 'Work', mergeable: true, seen: 0 }, PHONE)
    expect(mkdir(state, 'g', 'Other')).toMatchObject({ ok: true, id: 'g', name: 'Other' })
    expect(create(state, 'n', 'Plan.md', 'g')).toMatchObject({ ok: true, parent: 'g' })
  })
  describe('a note made apart with the same words is the same note (#2433)', () => {
    const hashes = new Map([
      ['here', 'ABC1'],
      ['other', 'ff00'],
    ])
    const hashOf = (id: string) => hashes.get(id)
    const made = (
      state: TreeState,
      id: string,
      name: string,
      hash?: string,
      context: OpContext = { ...PHONE, hashOf },
      parent: string | null = null,
    ) => {
      const op: Op = { op: opId(), t: 'create', id, kind: 'note', parent, name, seen: 0 }
      return applyOp(state, hash === undefined ? op : { ...op, hash }, context)
    }
    test('one of that name with the same hash takes it in, whatever the case of the hash', () => {
      const state = treeState()
      create(state, 'here', 'Same.md')
      const cursor = state.cursor
      expect(made(state, 'away', 'same.md', 'abc1')).toEqual({ op: expect.any(String), merged: 'here' })
      expect(state.entries.has('away')).toBe(false)
      expect(state.cursor).toBe(cursor)
    })
    test('a numbered one of that name with the same hash takes it in, the plain name first', () => {
      const state = treeState()
      create(state, 'other', 'Same.md')
      create(state, 'here', 'Same 2.md')
      expect(made(state, 'away', 'Same.md', 'abc1')).toEqual({ op: expect.any(String), merged: 'here' })
      hashes.set('other', 'abc1')
      expect(made(state, 'again', 'Same.md', 'abc1')).toEqual({ op: expect.any(String), merged: 'other' })
      hashes.set('other', 'ff00')
    })
    test('other words, no hash, or no way to read hashes give a second one its own number', () => {
      const state = treeState()
      create(state, 'here', 'Same.md')
      expect(made(state, 'away', 'Same.md', 'beef')).toMatchObject({ ok: true, id: 'away', name: 'Same 2.md' })
      expect(made(state, 'third', 'Same.md')).toMatchObject({ ok: true, id: 'third', name: 'Same 3.md' })
      expect(made(state, 'fourth', 'Same.md', 'abc1', PHONE)).toMatchObject({ ok: true, name: 'Same 4.md' })
    })
    test('a deleted one, one in another folder, or a file is no twin (lxorb/orden-issues#2044)', () => {
      const state = treeState()
      create(state, 'here', 'Same.md')
      applyOp(state, { op: opId(), t: 'delete', id: 'here', seen: state.cursor }, OWNER)
      expect(made(state, 'away', 'Same.md', 'abc1')).toMatchObject({ ok: true, id: 'away', name: 'Same.md' })
      mkdir(state, 'f', 'Work')
      const inner = made(state, 'inner', 'Same.md', 'abc1', { ...PHONE, hashOf }, 'f')
      expect(inner).toMatchObject({ ok: true, id: 'inner', parent: 'f' })
      const other = treeState()
      const file: Op = { op: opId(), t: 'create', id: 'here', kind: 'file', parent: null, name: 'Same.md', seen: 0 }
      applyOp(other, file, OWNER)
      expect(made(other, 'away', 'Same.md', 'abc1')).toMatchObject({ ok: true, id: 'away', name: 'Same 2.md' })
    })
    test('one renamed to that name is a twin only with the same words (lxorb/orden-issues#2044)', () => {
      const state = treeState()
      create(state, 'here', 'Draft.md')
      applyOp(state, { op: opId(), t: 'rename', id: 'here', name: 'Same.md', seen: state.cursor }, OWNER)
      expect(made(state, 'away', 'Same.md', 'beef')).toMatchObject({ ok: true, id: 'away', name: 'Same 2.md' })
      expect(made(state, 'again', 'Same.md', 'abc1')).toEqual({ op: expect.any(String), merged: 'here' })
      expect(made(state, 'draft', 'Draft.md', 'abc1')).toMatchObject({ ok: true, id: 'draft', name: 'Draft.md' })
    })
  })
  test('a folder delete refused for what another device put in it unseen takes nothing in it, hidden things too (lxorb/orden-issues#2063)', () => {
    const state = treeState()
    mkdir(state, 'f', 'Work')
    mkdir(state, 'g', 'Inner', 'f')
    create(state, 'own', 'Plan.md', 'g')
    create(state, 'secret', 'Secret.md', 'f')
    create(state, 'other', 'Ideas.md')
    const seen = state.cursor
    applyOp(state, { op: opId(), t: 'move', id: 'other', parent: 'f', seen }, PHONE)
    const before = JSON.stringify([...state.entries.values()])
    const hidden = (id: string) => id === 'secret'
    const refused = applyOp(state, { op: opId(), t: 'delete', id: 'f', seen }, { ...OWNER, hidden })
    expect(refused).toMatchObject({ refused: 'edited' })
    expect(JSON.stringify([...state.entries.values()])).toBe(before)
  })
  test('the account’s own bookkeeping is nobody’s word against a delete', () => {
    const row = { id: 'f', kind: 'folder', parent: null, name: 'Before', deleted: false, seq: 5, docSeq: 0 } as const
    const state = treeState([row])
    applyOp(state, { op: opId(), t: 'delete', id: 'f', seen: 1 }, OWNER)
    expect(state.entries.get('f')?.deleted).toBe(true)
  })
  test.each([
    ['written in', { seq: 9, docSeq: 9, docBy: 'phone', by: 'phone' }],
    ['written in by a program', { seq: 9, docSeq: 9 }],
    ['renamed', { seq: 9, docSeq: 2, docBy: 'laptop', by: 'phone' }],
    [
      'moved, then written in by the one who deletes',
      { seq: 9, docSeq: 9, docBy: 'laptop', by: 'laptop', placedSeq: 8, placedBy: 'phone' },
    ],
  ])('a row from before each device had its own mark still stands against a delete when it was %s', (_, row) => {
    const state = treeState([{ id: 'n', kind: 'note', parent: null, name: 'Plan.md', deleted: false, ...row }])
    expect(applyOp(state, { op: opId(), t: 'delete', id: 'n', seen: 5 }, OWNER)).toMatchObject({ refused: 'edited' })
    expect(applyOp(state, { op: opId(), t: 'delete', id: 'n', seen: 9 }, OWNER)).toMatchObject({ ok: true })
  })
  test('a new name is nobody’s word against a delete, and a new place is (lxorb/orden-issues#3016)', () => {
    const state = treeState()
    applyOp(state, { op: opId(), t: 'mkdir', id: 'f', parent: null, name: 'Work', seen: 0 }, OWNER)
    create(state, 'n', 'Plan.md')
    create(state, 'm', 'Moved.md')
    const seen = state.cursor
    applyOp(state, { op: opId(), t: 'rename', id: 'n', name: 'Later.md', seen }, PHONE)
    applyOp(state, { op: opId(), t: 'move', id: 'm', parent: 'f', seen }, PHONE)
    expect(state.entries.get('n')).toMatchObject({ name: 'Later.md', by: 'phone' })
    expect(applyOp(state, { op: opId(), t: 'delete', id: 'n', seen }, OWNER)).toMatchObject({ ok: true })
    expect(applyOp(state, { op: opId(), t: 'delete', id: 'm', seen }, OWNER)).toMatchObject({ refused: 'edited' })
  })
  test.each([
    ['a new name', { t: 'rename', name: 'Later.md' }],
    ['a new name and position', { t: 'move', parent: 'f', name: 'Later.md', pos: 'V' }],
  ] as const)(
    '%s given to something deleted is refused and leaves the account as it was (lxorb/orden-issues#3016)',
    (_, asked) => {
      const state = treeState()
      applyOp(state, { op: opId(), t: 'mkdir', id: 'f', parent: null, name: 'Work', seen: 0 }, OWNER)
      applyOp(state, { op: opId(), t: 'create', id: 'n', kind: 'note', parent: 'f', name: 'Plan.md', seen: 1 }, OWNER)
      const seen = state.cursor
      applyOp(state, { op: opId(), t: 'delete', id: 'f', seen }, OWNER)
      const held = () => JSON.stringify([state.cursor, ...state.entries.values()])
      const before = held()
      expect(applyOp(state, { op: opId(), id: 'n', seen, ...asked }, PHONE)).toMatchObject({ refused: 'gone' })
      expect(held()).toBe(before)
      expect(applyOp(state, { op: opId(), t: 'restore', id: 'n', seen }, OWNER)).toMatchObject({ name: 'Plan.md' })
    },
  )
  test('a folder one device deletes, one moves and one writes in is whole in its new place, whoever is first (lxorb/orden-issues#3300)', () => {
    const ends = (first: number, second: number) => {
      const state = treeState()
      for (const id of ['f', 'g']) mkdir(state, id, id)
      for (const id of ['n', 'm']) create(state, id, `${id}.md`, 'f')
      const seen = state.cursor
      const done = [
        () => applyOp(state, { op: opId(), t: 'delete', id: 'f', seen }, OWNER),
        () => applyOp(state, { op: opId(), t: 'move', id: 'f', parent: 'g', seen }, PHONE),
        () => contentChanged(state, 'n', 'tablet'),
      ]
      for (const one of [first, second, 3 - first - second]) done[one]?.()
      return [...state.entries.values()].map(({ id, parent, deleted }) => ({ id, parent, deleted }))
    }
    const whole = [
      { id: 'f', parent: 'g', deleted: false },
      { id: 'g', parent: null, deleted: false },
      { id: 'n', parent: 'f', deleted: false },
      { id: 'm', parent: 'f', deleted: false },
    ]
    for (const first of [0, 1, 2])
      for (const second of [0, 1, 2]) if (first !== second) expect(ends(first, second)).toEqual(whole)
  })
  test('a moved folder brings back nothing its device knew was deleted, and nothing deleted on its own (lxorb/orden-issues#3300)', () => {
    const state = treeState()
    for (const id of ['f', 'g']) mkdir(state, id, id)
    for (const id of ['n', 'm', 'o']) create(state, id, `${id}.md`, 'f')
    const before = state.cursor
    applyOp(state, { op: opId(), t: 'delete', id: 'o', seen: before }, OWNER)
    applyOp(state, { op: opId(), t: 'delete', id: 'f', seen: before }, OWNER)
    contentChanged(state, 'n', 'tablet')
    applyOp(state, { op: opId(), t: 'move', id: 'f', parent: 'g', seen: state.cursor }, PHONE)
    expect(state.entries.get('m')?.deleted).toBe(true)
    applyOp(state, { op: opId(), t: 'move', id: 'f', parent: null, seen: before }, PHONE)
    expect(state.entries.get('m')?.deleted).toBe(false)
    expect(state.entries.get('o')?.deleted).toBe(true)
  })
  test('a move by a device that heard half of a deletion brings back all of it (lxorb/orden-issues#3300)', () => {
    for (const half of [1, 2, 3]) {
      const state = treeState()
      for (const id of ['f', 'g']) mkdir(state, id, id)
      for (const id of ['n', 'm', 'o']) create(state, id, `${id}.md`, 'f')
      const before = state.cursor
      applyOp(state, { op: opId(), t: 'delete', id: 'f', seen: before }, OWNER)
      applyOp(state, { op: opId(), t: 'move', id: 'f', parent: 'g', seen: before + half }, PHONE)
      expect([...state.entries.values()].filter((one) => one.deleted)).toEqual([])
    }
  })
  test('a moved folder leaves a folder deleted later deleted, with all that is in it (lxorb/orden-issues#3300)', () => {
    const state = treeState()
    for (const id of ['f', 'g']) mkdir(state, id, id)
    mkdir(state, 's', 's', 'f')
    for (const id of ['n', 'm']) create(state, id, `${id}.md`, 's')
    create(state, 'o', 'o.md', 'f')
    const before = state.cursor
    applyOp(state, { op: opId(), t: 'delete', id: 'f', seen: before }, OWNER)
    contentChanged(state, 'n', 'tablet')
    applyOp(state, { op: opId(), t: 'delete', id: 's', seen: state.cursor }, OWNER)
    applyOp(state, { op: opId(), t: 'move', id: 'f', parent: 'g', seen: before }, PHONE)
    expect([...state.entries.values()].filter((one) => one.deleted).map((one) => one.id)).toEqual(['s', 'n', 'm'])
  })
  test('a new position in the list is nobody’s word against a delete, and everybody hears of it (lxorb/orden-issues#3033)', () => {
    const state = treeState()
    create(state, 'n', 'Plan.md')
    const seen = state.cursor
    applyOp(state, { op: opId(), t: 'place', id: 'n', pos: 'V', seen }, PHONE)
    expect(state.entries.get('n')).toMatchObject({ pos: 'V', seq: seen + 1, by: 'phone' })
    expect(applyOp(state, { op: opId(), t: 'delete', id: 'n', seen }, OWNER)).toMatchObject({ ok: true })
    expect(state.entries.get('n')?.deleted).toBe(true)
  })
  test('positions: each drag moves only its row, and stays with it through a rename', () => {
    const state = treeState()
    create(state, 'a', 'A.md')
    create(state, 'b', 'B.md')
    mkdir(state, 'f', 'Work')
    const seen = state.cursor
    applyOp(state, { op: opId(), t: 'place', id: 'a', pos: 'k', seen }, OWNER)
    applyOp(state, { op: opId(), t: 'place', id: 'b', pos: 'G', seen }, PHONE)
    applyOp(state, { op: opId(), t: 'place', id: 'b', pos: 'K', seen }, OWNER)
    applyOp(state, { op: opId(), t: 'rename', id: 'a', name: 'Z.md', seen }, PHONE)
    expect([state.entries.get('a')?.pos, state.entries.get('b')?.pos]).toEqual(['k', 'K'])
    applyOp(state, { op: opId(), t: 'move', id: 'a', parent: 'f', seen }, OWNER)
    expect(state.entries.get('a')?.pos).toBeUndefined()
    applyOp(state, { op: opId(), t: 'move', id: 'b', parent: 'f', pos: 'V', seen }, OWNER)
    expect(state.entries.get('b')?.pos).toBe('V')
    applyOp(state, { op: opId(), t: 'delete', id: 'b', seen: state.cursor }, OWNER)
    const late = applyOp(state, { op: opId(), t: 'place', id: 'b', pos: 'W', seen: state.cursor }, OWNER)
    expect(late).toMatchObject({ refused: 'gone' })
  })
  test("an item's metadata: two devices setting different keys both keep theirs", () => {
    const state = treeState()
    create(state, 'a', 'A.md')
    mkdir(state, 'f', 'Work')
    const seen = state.cursor
    const meta = (id: string, patch: Record<string, string | null>, as = OWNER) =>
      applyOp(state, { op: opId(), t: 'meta', id, meta: patch, seen }, as)
    meta('a', { icon: 'rocket', 'icon-color': 'red' })
    meta('a', { cover: 'sea.png' }, PHONE)
    meta('a', { icon: 'star' }, PHONE)
    applyOp(state, { op: opId(), t: 'rename', id: 'a', name: 'Z.md', seen }, OWNER)
    applyOp(state, { op: opId(), t: 'move', id: 'a', parent: 'f', seen }, OWNER)
    expect(state.entries.get('a')?.meta).toEqual({ icon: 'star', 'icon-color': 'red', cover: 'sea.png' })
    meta('a', { icon: null, 'icon-color': null, cover: null })
    expect(state.entries.get('a')?.meta).toBeUndefined()
    const before = state.cursor
    meta('a', { icon: null })
    expect(state.cursor).toBe(before)
    meta('a', { icon: 'leaf' }, PHONE)
    const stale = applyOp(state, { op: opId(), t: 'delete', id: 'a', seen: before }, OWNER)
    expect(stale).toMatchObject({ refused: 'edited' })
    applyOp(state, { op: opId(), t: 'delete', id: 'a', seen: state.cursor }, OWNER)
    expect(meta('a', { icon: 'x' })).toMatchObject({ refused: 'gone' })
  })
  test('a reader changes nothing', () => {
    const state = treeState()
    const op: Op = { op: opId(), t: 'mkdir', id: 'f', parent: null, name: 'F', seen: 0 }
    expect(applyOp(state, op, { role: 'read' })).toMatchObject({ refused: 'role' })
    expect(state.entries.size).toBe(0)
  })
  test('an unknown id or a parent that is not a folder is gone', () => {
    const state = treeState()
    create(state, 'n', 'Plan.md')
    const unknown = applyOp(state, { op: opId(), t: 'rename', id: 'x', name: 'Y', seen: 0 }, OWNER)
    expect(unknown).toMatchObject({ refused: 'gone' })
    expect(create(state, 'm', 'Inside.md', 'n')).toMatchObject({ refused: 'gone' })
  })
  test('a kind is read off the extension', () => {
    const names = ['Plan.md', 'Build.TERM', 'Build.term.md', 'thesis.chat', 'Web.url', 'Board.canvas', 'term', 'a.png']
    expect(names.map(kindOfName)).toEqual(['note', 'term', 'note', 'chat', 'url', 'canvas', 'file', 'file'])
  })
})
