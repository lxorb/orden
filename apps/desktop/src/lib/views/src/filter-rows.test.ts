import { cellValue, readBase } from '@orden/bases'
import { expect, test } from 'vitest'
import { filterOf, type HoldsOf, rowFor, rowsOf } from './filter-rows'
import { noteRow } from '@orden/bases/fixtures/rows'

const text: HoldsOf = (property) => (property === 'note.count' ? 'number' : 'other')
test('a quoted value that reads like a number stays quoted when another row changes', () => {
  const rows = rowsOf({ and: ['note.zip == "007"'] })
  const added = {
    ...rows,
    rows: [...rows.rows, { property: 'note.done', op: '==' as const, value: 'x' }],
  }
  expect(filterOf(added)).toEqual({ and: ['note.zip == "007"', 'note.done == "x"'] })
})
test('a quoted true stays a word, and a bare one stays a truth', () => {
  const rows = rowsOf({ or: ['note.flag == "true"', 'note.seen == true'] })
  expect(filterOf({ ...rows, join: 'and' })).toEqual({
    and: ['note.flag == "true"', 'note.seen == true'],
  })
})
test('a number in a list stays a number when another row changes', () => {
  const rows = rowsOf({ and: ['note.ratings.contains(5)'] }, text)
  const added = {
    ...rows,
    rows: [...rows.rows, { property: 'note.title', op: '==' as const, value: 'x' }],
  }
  expect(filterOf(added, text)).toEqual({ and: ['note.ratings.contains(5)', 'note.title == "x"'] })
})
test('a quoted value moved to another property is read afresh', () => {
  const [row] = rowsOf('note.zip == "007"').rows
  if (!row || 'kept' in row) throw new Error('no row')
  expect(filterOf({ join: 'and', rows: [rowFor('note.count', row.op, '5')] })).toBe('note.count == 5')
})
test('a date typed for a text property is still read as a date', () => {
  expect(filterOf({ join: 'and', rows: [{ property: 'note.due', op: '<', value: '2026-03-05' }] }, text)).toBe(
    'note.due < date("2026-03-05")',
  )
})
test.each(['note.due date', 'note.due-date', 'note.Priorität', 'note.a "b"', 'note.a.b', 'formula.Days left'])(
  'a filter on %s reads that property, and shows as a row again',
  (column) => {
    const name = column.slice(column.indexOf('.') + 1)
    const written = filterOf({ join: 'and', rows: [rowFor(column, '==', 'x')] })
    const base = readBase('views: [{ type: table }]')
    if (column.startsWith('formula.')) base.formulas[name] = '"x"'
    const [row] = rowsOf(written).rows
    expect(row).toEqual(rowFor(column, '==', 'x'))
    expect(cellValue(base, written as string, noteRow('A.md', { [name]: 'x' }), { today: '2026-10-04' } as never)).toBe(
      true,
    )
  },
)
