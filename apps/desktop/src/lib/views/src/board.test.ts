import type { Group, Row } from '@orden/bases'
import { describe, expect, it } from 'vitest'
import { indexWithout, nextCard, orderAfter, type Pending, withPending } from './board'
import { mergedOrder } from './edit'
import { noteRow } from './fixture'
import { rowKey } from './list-items'

const row = (name: string): Row => noteRow(`${name}.md`)
const names = (rows: readonly Row[]) => rows.map((one) => one.file.basename)
const group = (key: string, rows: Row[], sub?: Group[]): Group => ({
  key,
  rows,
  summaries: {},
  ...(sub ? { sub } : {}),
})
describe('orderAfter and indexWithout', () => {
  it('lands a card carried down its own column where it was let go', () => {
    const ids = ['A', 'B', 'C']
    expect(orderAfter(ids, 'A', indexWithout(2, 0))).toEqual(['B', 'A', 'C'])
    expect(orderAfter(ids, 'A', indexWithout(3, 0))).toEqual(['B', 'C', 'A'])
  })
  it('leaves a card carried up, or in from elsewhere, where it was let go', () => {
    expect(orderAfter(['A', 'B', 'C'], 'C', indexWithout(1, 2))).toEqual(['A', 'C', 'B'])
    expect(orderAfter(['A', 'B'], 'X', indexWithout(1, -1))).toEqual(['A', 'X', 'B'])
  })
})
describe('mergedOrder', () => {
  it('keeps the other lanes where they were', () => {
    expect(mergedOrder(['A', 'B', 'C', 'D'], ['C', 'A'])).toEqual(['C', 'B', 'A', 'D'])
  })
  it('takes in a card new to the column beside its lane neighbour', () => {
    expect(mergedOrder(['A', 'B', 'C'], ['A', 'X', 'C'])).toEqual(['A', 'X', 'B', 'C'])
    expect(mergedOrder(['A', 'B'], ['X', 'B'])).toEqual(['A', 'X', 'B'])
    expect(mergedOrder(['A'], ['X'])).toEqual(['A', 'X'])
  })
  it('takes a card from another lane of the column into this one', () => {
    expect(mergedOrder(['A', 'B', 'C'], ['B', 'A', 'C'])).toEqual(['B', 'A', 'C'])
  })
})
describe('withPending', () => {
  const [a, b, c, d] = [row('A'), row('B'), row('C'), row('D')]
  const moving = (extra: Partial<Pending>): Pending => ({
    card: rowKey(a),
    row: a,
    from: 'todo',
    to: 'done',
    key: 'done',
    index: 0,
    ...extra,
  })
  it('moves a card between columns', () => {
    const out = withPending([group('todo', [a, b]), group('done', [c])], [moving({ index: 1 })])
    expect(names(out[0]?.rows ?? [])).toEqual(['B'])
    expect(names(out[1]?.rows ?? [])).toEqual(['C', 'A'])
  })
  it('moves a card into its lane of the other column, and the column with it', () => {
    const groups = [
      group('todo', [a, b], [group('one', [a]), group('two', [b])]),
      group('done', [c, d], [group('one', [c]), group('two', [d])]),
    ]
    const out = withPending(groups, [moving({ fromLane: 'one', lane: 'two', index: 0 })])
    expect(names(out[0]?.rows ?? [])).toEqual(['B'])
    expect(out[0]?.sub?.map((lane) => names(lane.rows))).toEqual([[], ['B']])
    expect(names(out[1]?.rows ?? [])).toEqual(['C', 'A', 'D'])
    expect(out[1]?.sub?.map((lane) => names(lane.rows))).toEqual([['C'], ['A', 'D']])
  })
  it('moves a card to another lane of its own column', () => {
    const groups = [group('todo', [a, b], [group('one', [a]), group('two', [b])])]
    const out = withPending(groups, [moving({ to: 'todo', key: 'todo', fromLane: 'one', lane: 'two', index: 1 })])
    expect(names(out[0]?.rows ?? [])).toEqual(['B', 'A'])
    expect(out[0]?.sub?.map((lane) => names(lane.rows))).toEqual([[], ['B', 'A']])
  })
  it('opens a lane a column had no card in', () => {
    const groups = [group('todo', [a], [group('one', [a])]), group('done', [c], [group('one', [c])])]
    const out = withPending(groups, [moving({ fromLane: 'one', lane: 'two', index: 0 })])
    expect(out[1]?.sub?.map((lane) => [lane.key, names(lane.rows)])).toEqual([
      ['one', ['C']],
      ['two', ['A']],
    ])
    expect(names(out[1]?.rows ?? [])).toEqual(['C', 'A'])
  })
})
describe('nextCard', () => {
  const counts = [
    [2, 1],
    [0, 3],
    [1, 0],
  ]
  it.each([
    ['ArrowRight', [0, 0, 1], [0, 1, 0]],
    ['ArrowRight', [2, 0, 0], [2, 1, 0]],
    ['ArrowRight', [0, 1, 0], null],
    ['ArrowDown', [0, 0, 1], [2, 0, 0]],
    ['ArrowDown', [2, 0, 0], null],
    ['ArrowUp', [2, 0, 0], [0, 0, 1]],
    ['ArrowLeft', [1, 1, 2], [1, 0, 0]],
    ['End', [1, 1, 0], [1, 1, 2]],
  ] as const)('%s from %j', (key, [lane, column, index], to) => {
    const there = to && { lane: to[0], column: to[1], index: to[2] }
    expect(nextCard(counts, { lane, column, index }, key)).toEqual(there)
  })
})
