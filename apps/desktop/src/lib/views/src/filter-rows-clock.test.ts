import { describe, expect, test } from 'vitest'
import { filterOf, rowsOf } from './filter-rows'

describe('a filter that starts with today()', () => {
  test('is kept whole when another row is added in the builder', () => {
    const rows = rowsOf('note.due < today() && !note.done')
    expect(
      filterOf({
        ...rows,
        rows: [...rows.rows, { property: 'note.status', op: '==', value: 'x' }],
      }),
    ).toEqual({ and: ['note.due < today() && !note.done', 'note.status == "x"'] })
  })
  test('still reads a plain comparison with the clock as a row', () => {
    expect(rowsOf('note.due < today() + "7d"').rows).toEqual([
      { property: 'note.due', op: '<', value: 'today() + "7d"' },
    ])
  })
})
