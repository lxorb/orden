import { expect, test } from 'vitest'
import type { TreeEntry } from '../src/tree'
import { everyOrder, type Start } from './orders'

const at = (
  id: string,
  kind: TreeEntry['kind'],
  name: string,
  parent: string | null = null,
  deleted = false,
): Start => ({
  id,
  kind,
  name,
  parent,
  deleted,
})
test.each([
  ['nothing yet', 6, []],
  ['one note', 5, [at('n', 'note', 'a')]],
  ['one folder', 4, [at('f', 'folder', 'a')]],
  ['a note beside a folder', 4, [at('f', 'folder', 'a'), at('n', 'note', 'b')]],
  ['a note in a folder', 4, [at('f', 'folder', 'a'), at('n', 'note', 'b', 'f')]],
  ['a note two folders down', 4, [at('f', 'folder', 'a'), at('g', 'folder', 'b', 'f'), at('n', 'note', 'b', 'g')]],
  ['two folders', 4, [at('f', 'folder', 'a'), at('g', 'folder', 'b')]],
  ['a deleted note in a folder', 4, [at('f', 'folder', 'a'), at('n', 'note', 'b', 'f', true)]],
] as const)(
  'two devices that begin with %s end alike after any %i steps, lose no words and bring back nothing unasked',
  (_, depth, start) => {
    expect(everyOrder(start, depth, { made: 1, joins: false, broken: 1 }).broken).toEqual([])
    if (start.length < 2) expect(everyOrder(start, depth, { made: 1, joins: true, broken: 1 }).broken).toEqual([])
  },
)
test('a note taken out of a folder stays though the folder was deleted and another note kept or brought that back', () => {
  const start = [at('f', 'folder', 'a'), at('m', 'note', 'a', 'f'), at('n', 'note', 'b', 'f')]
  const only = ['write', 'move', 'delete'] as const
  expect(everyOrder(start, 5, { made: 0, joins: false, broken: 1, only }).broken).toEqual([])
})
