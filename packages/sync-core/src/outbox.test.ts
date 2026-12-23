import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { coalesce } from './outbox'
import { applyOp, nameKey, type TreeEntry, treeState } from './tree'
import type { CreateOp, Op } from './wire'

const note = (op: string, id: string, parent: string | null = null): CreateOp => ({
  ...{ op, t: 'create', id, kind: 'note', parent, name: 'Plan.md', seen: 0 },
})
const folder = (op: string, id: string): Op => ({ op, t: 'mkdir', id, parent: null, name: 'Work', seen: 0 })
const rename = (op: string, id: string, name: string, seen = 0): Op => ({ op, t: 'rename', id, name, seen })
const move = (op: string, id: string, parent: string | null): Op => ({ op, t: 'move', id, parent, seen: 0 })
const remove = (op: string, id: string): Op => ({ op, t: 'delete', id, seen: 0 })
describe('coalesce', () => {
  test('a title typed letter by letter is one rename, no newer than the first, or the name a new note is made with', () => {
    expect(coalesce([rename('1', 'n', 'P', 1), rename('2', 'n', 'Pl', 2)])).toEqual([rename('2', 'n', 'Pl', 1)])
    expect(coalesce([note('1', 'n'), rename('2', 'n', 'P.md'), rename('3', 'n', 'Pl.md')])).toEqual([
      { ...note('1', 'n'), name: 'Pl.md' },
    ])
  })
  test('what was made and deleted here is never sent, with all that was made in it, unless something was moved there', () => {
    const made = [folder('1', 'f'), note('2', 'n', 'f'), note('3', 'kept')]
    expect(coalesce([...made, remove('4', 'f')])).toEqual([note('3', 'kept')])
    const held = [...made, move('4', 'old', 'f'), remove('5', 'f')]
    expect(coalesce(held)).toEqual(held)
  })
  test('what was renamed, moved or deleted since it was made joins no other of its first name (#436)', () => {
    const day: Op = { ...note('1', 'n'), mergeable: { text: '' } }
    const place: Op = { op: '2', t: 'place', id: 'n', pos: 'V', seen: 0 }
    expect(coalesce([day, place])[0]).toHaveProperty('mergeable')
    for (const then of [rename('3', 'n', 'B.md'), move('3', 'n', 'f'), remove('3', 'n')]) {
      for (const ops of [
        [day, then],
        [day, place, then],
      ]) {
        for (const one of coalesce(ops)) expect(one).not.toHaveProperty('mergeable')
      }
    }
  })
  test('a change of case alone stays behind the create, which may join one of that name and carry it (lxorb/orden-issues#2113)', () => {
    const ops = [note('1', 'n'), rename('2', 'n', 'plan.md')]
    expect(coalesce(ops)).toEqual(ops)
  })
  test("property: folded or not, one device's changes leave the same tree, also where it makes things in a deleted folder (lxorb/orden-issues#2116)", () => {
    const me = { role: 'owner', device: 'me' } as const
    const start = treeState()
    const begun = [folder('s1', 'f'), folder('s2', 'g'), { ...folder('s3', 'h'), parent: 'g' }, note('s4', 'n')]
    for (const op of [...begun, { ...remove('s5', 'g'), seen: 4 }]) applyOp(start, op, me)
    start.done.clear()
    const after = (ops: readonly Op[]) => {
      const state = structuredClone(start)
      for (const op of ops) applyOp(state, op, me)
      return [...state.entries.values()]
        .filter((entry) => !entry.deleted)
        .map(({ id, parent, name }) => `${id} ${parent ?? ''}/${nameKey(name).replace(/( \d+)+(?=\.[^.]*$|$)/, '')}`)
        .sort()
    }
    const kinds = ['mkdir', 'create', 'rename', 'move', 'delete', 'restore'] as const
    const choice = fc.record({ t: fc.constantFrom(...kinds), one: fc.nat(), other: fc.nat() })
    const made = (choices: readonly { t: Op['t']; one: number; other: number }[]) => {
      const state = structuredClone(start)
      return choices.flatMap(({ t, one, other }, at): Op[] => {
        const all = [...state.entries.values()]
        const pick = (list: readonly TreeEntry[], nth: number) => list[nth % (list.length + 1)]?.id
        const live = all.filter((entry) => !entry.deleted)
        const own = { op: `o${String(at)}`, seen: state.cursor }
        const name = ['A.md', 'a.md', 'B.md', 'Work', 'Plan.md'][other % 5] ?? ''
        const id = t === 'mkdir' || t === 'create' ? `x${String(at)}` : pick(t === 'restore' ? all : live, one)
        if (id === undefined) return []
        const folders = (t === 'move' ? live : all).filter((entry) => entry.kind === 'folder')
        const into = { id, parent: pick(folders, other) ?? null }
        const op: Op =
          t === 'create'
            ? { ...own, t, ...into, kind: 'note', name }
            : t === 'mkdir'
              ? { ...own, t, ...into, name }
              : t === 'rename'
                ? { ...own, t, id, name }
                : t === 'move'
                  ? { ...own, t, ...into }
                  : { ...own, t: t === 'delete' ? t : 'restore', id }
        return 'ok' in applyOp(state, op, me) ? [op] : []
      })
    }
    fc.assert(
      fc.property(fc.array(choice, { maxLength: 30 }), (choices) => {
        const ops = made(choices)
        expect(after(coalesce(ops, (id) => start.entries.get(id)?.deleted === true))).toEqual(after(ops))
      }),
      { numRuns: 2000 },
    )
  })
})
