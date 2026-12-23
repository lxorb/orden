import { describe, expect, test } from 'vitest'
import type { GraphNode } from '../../graph/src/api'
import { graphFilter } from './filter'
import { parseQuery } from '@orden/scan/search/query'

const node = (id: string, tags: string[] = []): GraphNode => ({
  id,
  name: (id.split('/').pop() ?? id).replace(/\.md$/, ''),
  path: id,
  degree: 0,
  tags,
})
const PLAN = node('work/Plan.md', ['work/orden', 'later'])
const DIARY = node('Diary.md', ['diary'])
const SHOPPING = node('house/Shopping list.md')
const ALL = ['Plan', 'Diary', 'Shopping list']
const kept = (source: string, nodes: GraphNode[] = [PLAN, DIARY, SHOPPING]) =>
  nodes.filter(graphFilter(parseQuery(source)) ?? (() => true)).map((one) => one.name)
describe('a query over the picture of a space', () => {
  test.each([
    ['PLAN', ['Plan']],
    ['case: PLAN', []],
    ['house', ['Shopping list']],
    ['"list shopping"', []],
    ['path:work', ['Plan']],
    ['file:work', []],
    ['tag:work', ['Plan']],
    ['tag:wor', []],
    ['(plan OR diary) -tag:later', ['Diary']],
    ['/^Di/', ['Diary']],
    ['/^di/', []],
  ])('%s keeps %j', (source, names) => {
    expect(kept(source)).toEqual(names)
  })
})
describe('what the picture cannot answer', () => {
  test.each([
    '',
    '/(/',
    '-/(/',
    '[status:done]',
    '-[status:done]',
    '[status:done] OR diary',
    'task:',
    'task-todo:plan',
  ])('%j narrows nothing', (source) => {
    expect(kept(source)).toEqual(ALL)
  })
  test.each([
    ['line:(plan work)', ['Plan']],
    ['line:(plan diary)', []],
    ['-[status:done] -tag:diary', ['Plan', 'Shopping list']],
    ['task:(plan later) tag:later', ['Plan']],
  ])('and %s still narrows by the rest', (source, names) => {
    expect(kept(source)).toEqual(names)
  })
  test('says nothing at all, so a colour group of it colours no note', () => {
    expect(graphFilter(parseQuery('[status:done]'))).toBeNull()
    expect(graphFilter(parseQuery('-task:'))).toBeNull()
  })
})
test('a pattern over the names that backtracks without end is left aside like a pattern that is not one', () => {
  const matching = node('ab.md')
  expect(kept('/(a+)+b/', [matching, DIARY])).toEqual([matching.name, 'Diary'])
  expect(kept('/a+b/', [matching, DIARY])).toEqual([matching.name])
})
