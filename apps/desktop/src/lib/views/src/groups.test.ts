import { answer, readBase } from '@orden/bases'
import { describe, expect, test } from 'vitest'
import { optionsAt, typedAs } from './columns'
import { forgottenGroup, renamedGroup, setManualOrder, setOptions } from './edit'
import { noteRow } from '@orden/bases/fixtures/rows'
import { propertyName } from './words'

const base = readBase(`views:
  - type: kanban
    name: Board
    groupBy:
      property: note.status
      direction: ASC
    orden:
      order:
        a: [z.md]
        b: [x.md, y.md]
      hidden: [a]
      groups: [b, a, c]
`)
describe('a column renamed, merged or deleted', () => {
  test('a rename keeps its order, its hiding and its place', () => {
    const orden = renamedGroup(base, 'note.status', 'a', 'd').views[0]?.orden
    expect(orden?.order).toEqual({ b: ['x.md', 'y.md'], d: ['z.md'] })
    expect(orden?.hidden).toEqual(['d'])
    expect(orden?.groups).toEqual(['b', 'd', 'c'])
  })
  test('a merge keeps both orders, the target first, and does not hide the target', () => {
    const orden = renamedGroup(base, 'status', 'a', 'b', true).views[0]?.orden
    expect(orden?.order).toEqual({ b: ['x.md', 'y.md', 'z.md'] })
    expect(orden?.hidden).toEqual([])
    expect(orden?.groups).toEqual(['b', 'c'])
  })
  test('a column and a property called constructor are like any other', () => {
    const named = setOptions(renamedGroup(base, 'status', 'a', 'constructor'), 'constructor', () => [{ value: 'x' }])
    const moved = setManualOrder(setManualOrder(base, 0, 'constructor', ['q.md']), 0, 'toString', ['r.md'])
    expect(named.views[0]?.orden.order?.constructor).toEqual(['z.md'])
    expect(optionsAt(named, 'constructor')).toEqual([{ value: 'x' }])
    expect(propertyName('constructor')).toBe('constructor')
    expect(Object.keys(moved.views[0]?.orden.order ?? {})).toEqual(['a', 'b', 'constructor', 'toString'])
    const rows = [noteRow('q.md', 'status: constructor'), noteRow('s.md', 'status: valueOf')]
    const context = { today: '2026-10-05', now: '2026-10-05T09:00:00' }
    expect(answer(base, 0, rows, context).groups.map((one) => one.key)).toEqual(['constructor', 'valueOf'])
  })
  test('a deleted option leaves no key behind', () => {
    const orden = forgottenGroup(base, 'note.status', 'a').views[0]?.orden
    expect(orden?.order).toEqual({ b: ['x.md', 'y.md'] })
    expect(orden?.hidden).toEqual([])
    expect(orden?.groups).toEqual(['b', 'c'])
  })
})
test.each([
  ['number', '7.50', 7.5],
  ['number', 'many', 'many'],
  ['date', '2026-03-10', { kind: 'date', iso: '2026-03-10' }],
  ['date', '2026-03-10 23:00', { kind: 'date', iso: '2026-03-10', time: '23:00' }],
  ['text', ' two words ', 'two words'],
  ['text', '  ', null],
] as const)('a %s typed as "%s" is read as what it says', (kind, said, value) => {
  expect(typedAs(kind, said)).toEqual(value)
})
