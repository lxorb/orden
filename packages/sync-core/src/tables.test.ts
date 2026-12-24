import { renderMarkdown } from '@orden/markdown'
import fc from 'fast-check'
import { expect, test } from 'vitest'
import { mergedOn } from './merged-on'

interface Grid {
  columns: string[]
  rows: { name: string; cells: string[] }[]
}
const ROWS = ['row', 'less rows', 'row moved'] as const
const COLUMNS = ['column', 'less columns', 'column moved'] as const
const KINDS = [...ROWS, ...COLUMNS, 'cell', 'cell', 'name', 'gone', 'less text'] as const
const ANEW = [
  ['cell', 'row moved'],
  ['cell', 'name'],
  ['name', 'column moved'],
  ['less columns', 'row'],
  ['less columns', 'less rows'],
  ['less columns', 'row moved'],
] as const
type Change = readonly [(typeof KINDS)[number], number, number, number]
const changes = fc
  .array(fc.tuple(fc.constantFrom(...KINDS), fc.nat(9), fc.nat(9), fc.nat(1)), { minLength: 1, maxLength: 3 })
  .filter((all) => !['column', 'less columns'].every((kind) => all.some(([one]) => one === kind)))
const size = fc.integer({ min: 1, max: 4 })
const word = (row: string, column: string, by: string) => `${row.repeat(9)}z${column}z${by}`
const place = (said: string) => said.split('z').slice(0, 2)
function gridOf(letters: string, wide: number, blank: number): Grid {
  const columns = Array.from({ length: wide }, (_, at) => `c${String(at)}`)
  const rows = Array.from(letters).map((name, row) => {
    const empty = (at: number) => row > 0 && at > 0 && (row + at) % 3 < blank
    return { name, cells: columns.map((column, at) => (empty(at) ? '' : word(name, column, 'b'))) }
  })
  return { columns, rows }
}
function change({ columns, rows }: Grid, [kind, one, other]: Change, by: string, letter: string): void {
  if (!rows.length) return
  const row = 1 + (one % Math.max(1, rows.length - 1))
  const column = other % columns.length
  if (kind === 'row') rows.splice(row, 0, { name: letter, cells: columns.map((name) => word(letter, name, by)) })
  else if (kind === 'column') {
    columns.splice(column, 0, `c${by}`)
    for (const [at, { name, cells }] of rows.entries()) cells.splice(column, 0, at % 2 ? '' : word(name, `c${by}`, by))
  } else if (kind === 'less rows' && rows.length > 2) rows.splice(row, 1)
  else if (kind === 'less columns' && columns.length > 1)
    for (const list of [columns, ...rows.map(({ cells }) => cells)]) list.splice(column, 1)
  else if (kind === 'row moved') rows.splice(1, 0, ...rows.splice(row, 1))
  else if (kind === 'column moved')
    for (const list of [columns, ...rows.map(({ cells }) => cells)]) list.push(...list.splice(column, 1))
  else if (kind === 'gone') rows.length = 0
  const written = kind === 'name' ? rows[0] : kind === 'cell' ? rows[row] : undefined
  if (written) written.cells[column] = word(written.name, columns[column] ?? '', by)
}
function written(grids: readonly Grid[], wide: number, end: string, less: boolean): string {
  const line = (cells: readonly string[]) => `| ${cells.map((cell) => cell.padEnd(wide)).join(' | ')} |`
  const tables = grids.map(({ columns, rows: [names, ...rows] }) =>
    names ? [names.cells, columns.map(() => '---'), ...rows.map(({ cells }) => cells)].map(line).join('\n') : '',
  )
  const said = ['Before.', tables[0], less ? '' : 'Between.', tables[1], 'After.'].filter(Boolean).join('\n\n')
  return `${said}\n`.replaceAll('\n', end)
}
const wordsIn = (text: string): string[] => text.match(/[a-t]{9}z\w+z\w+/g) ?? []
function drawn(text: string): string[][][][] {
  return [...renderMarkdown(text).matchAll(/<table[\s\S]*?<\/table>/g)].map(([table]) =>
    [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, row = '']) =>
      [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(([, cell = '']) => wordsIn(cell)),
    ),
  )
}
test('two changes to a note with tables keep every word written, once, in its row and under its name', () => {
  const how = fc.record({
    sizes: fc.tuple(size, size, size, size),
    blank: fc.nat(2),
    wide: fc.constantFrom(0, 14),
    end: fc.constantFrom('\n', '\r\n'),
  })
  fc.assert(
    fc.property(how, changes, changes, ({ sizes, blank, wide, end }, mine, theirs) => {
      const side = (all: readonly Change[], who: string, letters: string) => {
        const grids = [
          gridOf('abcde'.slice(0, sizes[0] + 1), sizes[1], blank),
          gridOf('fghij'.slice(0, sizes[2] + 1), sizes[3], blank),
        ]
        for (const [at, one] of all.entries()) {
          const grid = grids[one[3]]
          if (grid) change(grid, one, `${who}${String(at)}`, letters.charAt(at))
        }
        const less = all.some(([kind]) => kind === 'less text')
        return written(grids, wide, end, less)
      }
      const [base, local, remote] = [side([], '', ''), side(mine, 'l', 'mno'), side(theirs, 'm', 'pqr')]
      const merged = mergedOn(base, local, remote)
      const [tables, there] = [drawn(merged), wordsIn(merged)]
      expect(tables.flat(3).sort(), merged).toEqual([...there].sort())
      const added = [...wordsIn(local), ...wordsIn(remote)].filter((said) => !base.includes(said))
      expect(there.filter((said) => !base.includes(said)).sort(), merged).toEqual(added.sort())
      const kept = wordsIn(base).filter((said) => local.includes(said) && remote.includes(said))
      expect(there, merged).toEqual(expect.arrayContaining(kept))
      const rows = tables.flat().flatMap((cells) => [...new Set(cells.flat().map((said) => place(said)[0]))])
      const known = [mine, theirs].every((all) =>
        ANEW.every((kinds) => !kinds.every((kind) => all.some(([one]) => one === kind))),
      )
      if (known) expect(new Set(rows).size, merged).toBe(rows.length)
      expect(merged.split(end).join(''), merged).not.toContain('\n')
      for (const table of tables) {
        for (const cells of table) {
          if (known) expect(new Set(cells.flat().map((said) => place(said)[0])).size, merged).toBeLessThanOrEqual(1)
          for (const [at, words] of cells.entries()) {
            const names = table[0]?.[at]?.map((name) => place(name)[1])
            for (const said of words) expect(names, merged).toContain(place(said)[1])
          }
        }
      }
    }),
    { numRuns: 1500 },
  )
})
