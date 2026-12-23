import { describe, expect, test } from 'vitest'
import { coalesce } from './outbox'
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
})
