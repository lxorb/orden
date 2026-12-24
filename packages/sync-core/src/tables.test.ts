import { renderMarkdown } from '@orden/markdown'
import fc from 'fast-check'
import { expect, test } from 'vitest'
import { mergedOn } from './merged-on'

type Grid = string[][]
const ROWS = ['row', 'less rows', 'row moved'] as const
const COLUMNS = ['column', 'less columns', 'column moved'] as const
const KINDS = [...ROWS, ...COLUMNS, 'cell', 'name', 'gone'] as const
type Change = readonly [(typeof KINDS)[number], number, number]
const changes = fc
  .array(fc.tuple(fc.constantFrom(...KINDS), fc.nat(9), fc.nat(9)), { minLength: 1, maxLength: 3 })
  .filter((all) => !['column', 'less columns'].every((kind) => all.some(([one]) => one === kind)))
const size = fc.integer({ min: 1, max: 4 })
const place = (word: string) => word.split('z').slice(0, 2)
function changed(before: Grid, [kind, one, other]: Change, by: string): Grid {
  const grid = before.map((row) => [...row])
  const wide = grid[0]?.length ?? 0
  if (!wide || kind === 'gone') return []
  const [row, column] = [1 + (one % Math.max(1, grid.length - 1)), other % wide]
  const rowOf = place(grid[row]?.find(Boolean) ?? '')[0]
  const columnOf = place(grid[0]?.[column] ?? '')[1] ?? ''
  if (kind === 'row') {
    const cells = grid[0]?.map((name) => `r${by}z${place(name)[1] ?? ''}z${by}`) ?? []
    grid.splice(row, 0, cells)
  } else if (kind === 'column') {
    for (const [at, cells] of grid.entries()) {
      const own = place(cells.find(Boolean) ?? '')[0] ?? ''
      cells.splice(column, 0, at % 2 ? '' : `${own}zc${by}z${by}`)
    }
  } else if (kind === 'less rows' && grid.length > 2) grid.splice(row, 1)
  else if (kind === 'less columns' && wide > 1) for (const cells of grid) cells.splice(column, 1)
  else if (kind === 'row moved') grid.splice(1, 0, ...grid.splice(row, 1))
  else if (kind === 'column moved') for (const cells of grid) cells.push(...cells.splice(column, 1))
  else if (kind === 'cell' && grid[row] && rowOf) grid[row][column] = `${rowOf}z${columnOf}z${by}`
  else if (kind === 'name' && grid[0]) grid[0][column] = `r0z${columnOf}z${by}`
  return grid
}
function written(grid: Grid, wide: number): string {
  const line = (cells: readonly string[]) => `| ${cells.map((cell) => cell.padEnd(wide)).join(' | ')} |`
  const [names = [], ...rows] = grid
  const table = [names, names.map(() => '---'), ...rows].map(line).join('\n')
  return ['Before.', ...(grid.length ? [table] : []), 'After.'].join('\n\n') + '\n'
}
const wordsIn = (text: string): string[] => text.match(/r\w+z\w+z\w+/g) ?? []
function drawn(text: string): string[][][] {
  const rows = [...renderMarkdown(text).matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
  return rows.map(([, row = '']) =>
    [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(([, cell = '']) => wordsIn(cell)),
  )
}
test('two changes to one table keep every word written, in the row and under the name it was written for', () => {
  fc.assert(
    fc.property(size, size, changes, changes, fc.constantFrom(0, 12), (rows, columns, mine, theirs, wide) => {
      const first = Array.from({ length: rows + 1 }, (_, row) =>
        Array.from({ length: columns }, (_, column) => `r${String(row)}zc${String(column)}zb`),
      )
      const side = (all: readonly Change[], who: string) =>
        written(
          all.reduce((grid, one, at) => changed(grid, one, `${who}${String(at)}`), first),
          wide,
        )
      const [base, local, remote] = [written(first, wide), side(mine, 'l'), side(theirs, 'm')]
      const merged = mergedOn(base, local, remote)
      const [table, there] = [drawn(merged), wordsIn(merged)]
      expect(table.flat(2).sort(), merged).toEqual([...there].sort())
      const added = [...wordsIn(local), ...wordsIn(remote)].filter((word) => !base.includes(word))
      expect(there.filter((word) => !base.includes(word)).sort(), merged).toEqual(added.sort())
      const kept = wordsIn(base).filter((word) => local.includes(word) && remote.includes(word))
      expect(there, merged).toEqual(expect.arrayContaining(kept))
      for (const cells of table) {
        expect(new Set(cells.flat().map((word) => place(word)[0])).size, merged).toBeLessThanOrEqual(1)
        for (const [at, words] of cells.entries()) {
          const names = table[0]?.[at]?.map((name) => place(name)[1])
          for (const word of words) expect(names, merged).toContain(place(word)[1])
        }
      }
    }),
    { numRuns: 1500 },
  )
})
