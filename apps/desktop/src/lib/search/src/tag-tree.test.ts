import { expect, test } from 'vitest'
import { liftedFrom, nodesIn, renamedTo, tagTree } from './tag-tree'

const drawn = (...tags: [tag: string, notes: number][]) =>
  nodesIn(tagTree(tags.map(([tag, notes]) => ({ tag, notes })))).map((node) => `${node.path} ${node.notes}`)
test('every level of a tag is a node, sorted at each level, with the notes given for it and not those below', () => {
  expect(drawn(['#work', 5], ['#work/z/deep', 2], ['#work/a', 1], ['#apple', 1])).toEqual([
    'apple 1',
    'work 5',
    'work/a 1',
    'work/z 0',
    'work/z/deep 2',
  ])
})
test('a tag is one node however it is spelled, and an empty level is none', () => {
  expect(drawn(['#Work/Orden', 1], ['#work/orden', 1], ['#work/', 3], ['#a//b', 1])).toEqual([
    'a 0',
    'a/b 1',
    'work 3',
    'work/orden 2',
  ])
})
test.each([
  ['work/orden', 'Core', 'work/core'],
  ['work', 'jobs', 'jobs'],
  ['work/orden', 'core/orden', 'work/core/orden'],
  ['work', 'work/orden', 'work/orden'],
  ['work/orden', 'orden', null],
  ['work/orden', ' / ', null],
])('%s renamed to %s is %s', (path, name, to) => {
  expect(renamedTo(path, name)).toBe(to)
})
test('a node is lifted to its parent, and one at the top has nowhere to go', () => {
  expect(liftedFrom('work/orden/canvas')).toBe('work/orden')
  expect(liftedFrom('work')).toBeNull()
})
