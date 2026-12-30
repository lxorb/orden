import { describe, expect, test } from 'vitest'
import { displayWidth, parseTable, serializeTable } from './model'
import { insertColumn, insertRow, moveColumn, moveRow, removeColumn, removeRow, setAlign, setCell } from './changed'
import { sortRows } from './sort'

const SOURCE = ['| Name | Size |', '| :--- | ---: |', '| a    | 1    |', '| b    | 2    |'].join('\n')
describe('parsing', () => {
  test('reads header, alignment and rows', () => {
    expect(parseTable(SOURCE)).toEqual({
      header: ['Name', 'Size'],
      align: ['left', 'right'],
      rows: [
        ['a', '1'],
        ['b', '2'],
      ],
    })
  })
  test('reads centre alignment', () => {
    expect(parseTable('| a |\n| :-: |\n| 1 |')?.align).toEqual(['center'])
  })
  test('reads absent alignment as null', () => {
    expect(parseTable('| a |\n| --- |\n| 1 |')?.align).toEqual([null])
  })
  test('pads ragged rows to a rectangle', () => {
    expect(parseTable('| a | b |\n| - | - |\n| 1 |')?.rows).toEqual([['1', '']])
  })
  test('keeps escaped pipes inside a cell', () => {
    expect(parseTable('| a\\|b |\n| - |\n| 1 |')?.header).toEqual(['a\\|b'])
  })
  test('keeps an escaped pipe that ends a row', () => {
    expect(parseTable('| a | b\\|\n| - | - |\n| 1 | 2 |')?.header).toEqual(['a', 'b\\|'])
    expect(parseTable('| a | b |\n| - | - |\n| 1 | 2\\|')?.rows).toEqual([['1', '2\\|']])
  })
  test('reads a closing pipe as the end of the row, not another cell', () => {
    expect(parseTable('| a | b |\n| - | - |\n| 1 | 2 |')?.header).toEqual(['a', 'b'])
    expect(parseTable('a | b\n- | -\n1 | 2')?.header).toEqual(['a', 'b'])
  })
  test('keeps an empty last cell', () => {
    expect(parseTable('| a | b |\n| - | - |\n| 1 |  |')?.rows).toEqual([['1', '']])
  })
  test.each([['just a paragraph'], ['| a |\nnot a delimiter\n| 1 |']])('%j', (input) =>
    expect(parseTable(input)).toBeNull(),
  )
})
describe('a cell that ends in a backslash', () => {
  test('an escaped backslash does not escape the pipe after it, as the renderer reads it', () => {
    expect(parseTable('| C:\\\\| D |\n|---|---|\n| 1 | 2 |')?.header).toEqual(['C:\\\\', 'D'])
  })
  test('an odd run still does', () => {
    expect(parseTable('| a\\\\\\| b | c |\n|---|---|\n| 1 | 2 |')?.header).toEqual(['a\\\\\\| b', 'c'])
    expect(parseTable('| a\\| b | c |\n|---|---|\n| 1 | 2 |')?.header).toEqual(['a\\| b', 'c'])
  })
})
describe('serializing', () => {
  test('round-trips without changing meaning', () => {
    const model = parseTable(SOURCE)!
    expect(parseTable(serializeTable(model))).toEqual(model)
  })
  test('aligns pipes to the widest cell', () => {
    expect(serializeTable(parseTable('|a|bb|\n|-|-|\n|cccc|d|')!)).toBe(
      ['| a    | bb  |', '| ---- | --- |', '| cccc | d   |'].join('\n'),
    )
  })
  test('writes alignment markers back', () => {
    const model = setAlign(parseTable('| a |\n| - |\n| 1 |')!, 0, 'center')
    expect(serializeTable(model).split('\n')[1]).toBe('| :-: |')
  })
})
describe('editing', () => {
  const model = parseTable(SOURCE)!
  test('sets a body cell', () => {
    expect(setCell(model, 0, 1, '9').rows[0]).toEqual(['a', '9'])
  })
  test('sets a header cell with row -1', () => {
    expect(setCell(model, -1, 0, 'Label').header).toEqual(['Label', 'Size'])
  })
  test('escapes a pipe typed into a cell', () => {
    expect(setCell(model, 0, 0, 'x|y').rows[0]?.[0]).toBe('x\\|y')
  })
  test('does not escape a pipe that is escaped already', () => {
    expect(setCell(model, 0, 0, 'x\\|y').rows[0]?.[0]).toBe('x\\|y')
    const twice = setCell(setCell(model, 0, 0, 'x|y'), 0, 0, 'x\\|y')
    expect(twice.rows[0]?.[0]).toBe('x\\|y')
  })
  test('flattens a newline typed into a cell', () => {
    expect(setCell(model, 0, 0, 'x\ny').rows[0]?.[0]).toBe('x y')
  })
  test('inserts and removes columns', () => {
    expect(insertColumn(model, 1).header).toEqual(['Name', '', 'Size'])
    expect(removeColumn(model, 0).header).toEqual(['Size'])
  })
  test('refuses to remove the last column', () => {
    const single = parseTable('| a |\n| - |\n| 1 |')!
    expect(removeColumn(single, 0)).toEqual(single)
  })
  test('refuses an index that is not a row or a column', () => {
    expect(removeColumn(model, -1)).toEqual(model)
    expect(removeColumn(model, 2)).toEqual(model)
    expect(removeRow(model, -1)).toEqual(model)
    expect(removeRow(model, 2)).toEqual(model)
    expect(moveColumn(model, -1, 0)).toEqual(model)
    expect(moveRow(model, -1, 0)).toEqual(model)
  })
  test('inserts and removes rows', () => {
    expect(insertRow(model, 1).rows).toEqual([
      ['a', '1'],
      ['', ''],
      ['b', '2'],
    ])
    expect(removeRow(model, 0).rows).toEqual([['b', '2']])
  })
  test('reorders rows', () => {
    expect(moveRow(model, 0, 1).rows).toEqual([
      ['b', '2'],
      ['a', '1'],
    ])
  })
  test('ignores a row move that leaves the table', () => {
    expect(moveRow(model, 0, -1)).toEqual(model)
  })
  test('reorders columns with their alignment', () => {
    const moved = moveColumn(model, 0, 1)
    expect(moved.header).toEqual(['Size', 'Name'])
    expect(moved.align).toEqual(['right', 'left'])
  })
})
describe('display width', () => {
  test.each([
    ['ab', 2],
    ['日本', 4],
  ])('%j', (input, wanted) => expect(displayWidth(input)).toEqual(wanted))
  test('aligns a CJK table', () => {
    const source = serializeTable(parseTable('| 名前 | x |\n| - | - |\n| ab | y |')!)
    const [header = '', , body = ''] = source.split('\n')
    expect(displayWidth(header)).toBe(displayWidth(body))
  })
})
describe('sorting by a column', () => {
  const sorted = (source: string, column: number, order: 'up' | 'down' = 'up') =>
    sortRows(parseTable(source)!, column, order).rows.map((row) => row[column])
  test.each([
    ['| a |\n| - |\n| pear |\n| apple |\n| fig |', ['apple', 'fig', 'pear'], 0],
    ['| n |\n| - |\n| 9 |\n| 10 |\n| 100 |', ['9', '10', '100'], 0],
    ['| n |\n| - |\n| -3 |\n| 2 |\n| 0.5 |', ['-3', '0.5', '2'], 0],
    ['| p |\n| - |\n| $1,200 |\n| $99 |\n| $300 |', ['$99', '$300', '$1,200'], 0],
    ['| d |\n| - |\n| 2025-10-01 |\n| 2025-09-08 |', ['2025-09-08', '2025-10-01'], 0],
  ])('%j', (input, wanted, extra) => expect(sorted(input, extra)).toEqual(wanted))
  test('a name with a number in it is a name', () => {
    const source = '| r |\n| - |\n| Room 5 |\n| Hall 1 |\n| Attic 3 |\n| Basement |'
    expect(sorted(source, 0)).toEqual(['Attic 3', 'Basement', 'Hall 1', 'Room 5'])
  })
  test('a column of numbers and words sorts the same from any order', () => {
    const cells = ['1,000', '999', '5x']
    const orders = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ].map((order) => `| n |\n| - |\n${order.map((at) => `| ${cells[at]} |`).join('\n')}`)
    for (const source of orders) expect(sorted(source, 0)).toEqual(['999', '1,000', '5x'])
  })
  test.each([
    ['| a |\n| - |\n| pear |\n| apple |', ['pear', 'apple'], 0, 'down' as const],
    ['| a |\n| - |\n| b |\n|  |\n| a |', ['a', 'b', ''], 0, 'up' as const],
    ['| a |\n| - |\n| b |\n|  |\n| a |', ['b', 'a', ''], 0, 'down' as const],
  ])('%j', (input, wanted, extra, last) => expect(sorted(input, extra, last)).toEqual(wanted))
  test('rows that tie stay in the order they were written', () => {
    const model = parseTable('| a | b |\n| - | - |\n| x | one |\n| x | two |\n| a | three |')!
    expect(sortRows(model, 0, 'up').rows.map((row) => row[1])).toEqual(['three', 'one', 'two'])
  })
  test('the whole row travels, not just the cell', () => {
    const model = parseTable('| a | b |\n| - | - |\n| 2 | two |\n| 1 | one |')!
    expect(sortRows(model, 0, 'up').rows).toEqual([
      ['1', 'one'],
      ['2', 'two'],
    ])
  })
  test('the header is never sorted into the body', () => {
    const model = parseTable('| zzz |\n| - |\n| b |\n| a |')!
    expect(sortRows(model, 0, 'up').header).toEqual(['zzz'])
  })
  test('and a table with nothing to reorder is left exactly as it was', () => {
    const one = parseTable('| a |\n| - |\n| only |')!
    expect(sortRows(one, 0, 'up')).toBe(one)
    const already = parseTable('| a |\n| - |\n| a |\n| b |')!
    expect(sortRows(already, 0, 'up')).toBe(already)
    const model = parseTable('| a |\n| - |\n| b |\n| a |')!
    expect(sortRows(model, 5, 'up')).toBe(model)
    expect(sortRows(model, -1, 'up')).toBe(model)
  })
})
describe('a table of very many rows', () => {
  test('is read and written without passing every row as an argument', () => {
    const rows = Array.from({ length: 300_000 }, (_, at) => `| ${at} | ${at % 3 ? 'b' : 'wider'} |`)
    const model = parseTable(['| a | b |', '| --- | --- |', ...rows].join('\n'))
    expect(model?.rows).toHaveLength(300_000)
    expect(model?.header).toHaveLength(2)
    const written = model ? serializeTable(model) : ''
    expect(written.split('\n')[2]).toBe('| 0      | wider |')
  })
})
describe('a cell far longer than the rest', () => {
  const long = 'a sentence that keeps going well past what any other cell in its column holds'
  const model = parseTable(`| a | b |\n| - | - |\n| 1 | ${long} |\n| 3 | 4 |`)!
  test('does not pad every other row out to its length', () => {
    const [header, rule, , short] = serializeTable(model).split('\n')
    expect(header).toBe(`| a   | ${'b'.padEnd(40)} |`)
    expect(rule).toBe(`| --- | ${'-'.repeat(40)} |`)
    expect(short).toBe(`| 3   | ${'4'.padEnd(40)} |`)
  })
  test('is written whole and read back the same', () => {
    expect(serializeTable(model).split('\n')[2]).toBe(`| 1   | ${long} |`)
    expect(parseTable(serializeTable(model))).toEqual(model)
  })
})
