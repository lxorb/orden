import { renderMarkdown } from '@orden/markdown'
import { describe, expect, test } from 'vitest'
import { sourceOf } from './sources'
import { readTable, tableOf } from './table'
import { file, noteAt } from './fixtures'

const CSV = [
  'Name,Status,Pages,Created,Notes',
  'Dune,Read,412,January 2 2026,"Long, and worth it"',
  'Ubik,Reading,224,March 4 2026,',
].join('\n')
describe('a CSV as one table', () => {
  test('is one note holding every row', async () => {
    const plan = await readTable([file('Books.csv', CSV)])
    expect(plan.files).toHaveLength(1)
    const text = noteAt(plan, 'Books.md')
    expect(text).toContain('# Books')
    expect(text).toContain('| Name | Status | Pages | Created | Notes |')
    expect(text).toContain('| Dune | Read | 412 | January 2 2026 | Long, and worth it |')
  })
  test('a Notion database is named without its id, and its every-row table is the one read', async () => {
    const plan = await readTable([
      file('Books 1a2b3c4d5e6f78901a2b3c4d5e6f7890.csv', 'Name\nDune\n'),
      file('Books 1a2b3c4d5e6f78901a2b3c4d5e6f7890_all.csv', 'Name\nDune\nUbik\n'),
    ])
    expect(plan.files.map((one) => one.path)).toEqual(['Books.md'])
    expect(plan.skipped).toEqual(['Books 1a2b3c4d5e6f78901a2b3c4d5e6f7890.csv'])
    expect(noteAt(plan, 'Books.md')).toContain('| Ubik |')
  })
  test("a cell's dollars, tildes and percent signs are its words", () => {
    const table = tableOf(['Price ~ish'], [{ 'Price ~ish': '$5-$10 | %%d' }])
    expect(table.split('\n')[2]).toBe('| \\$5-\\$10 \\| %\\%d |')
    expect(renderMarkdown(table)).toContain('<td>$5-$10 | %%d</td>')
    expect(renderMarkdown(table)).toContain('<th>Price ~ish</th>')
  })
  test('a pipe inside a cell does not become a column', () => {
    const table = tableOf(['A'], [{ A: 'one | two' }])
    expect(table.split('\n')[2]).toBe('| one \\| two |')
  })
  test('a tag typed into a cell or a column name opens no markup', () => {
    const table = tableOf(['<b>Name</b>'], [{ '<b>Name</b>': '<img src="https://x.example/p.png">' }])
    expect(table).not.toMatch(/(?<!\\)<(?=[A-Za-z/])/)
    expect(table).toContain('\\<b>Name\\</b>')
  })
  test("a file saved in Windows' own code page arrives with its accents", async () => {
    const bytes = new Uint8Array([...new TextEncoder().encode('Name\nCaf'), 0xe9])
    const plan = await readTable([sourceOf('Places.csv', bytes)])
    expect(noteAt(plan, 'Places.md')).toContain('| Café |')
  })
  test('a tab separated file is a table as well', async () => {
    const plan = await readTable([file('Books.tsv', 'Name\tPages\nDune\t412\n')])
    expect(noteAt(plan, 'Books.md')).toContain('| Dune | 412 |')
  })
})
test('a file with no rows in it says so rather than making an empty note', async () => {
  const plan = await readTable([file('Empty.csv', '')])
  expect(plan.files).toHaveLength(0)
  expect(plan.lost).toHaveLength(1)
})
