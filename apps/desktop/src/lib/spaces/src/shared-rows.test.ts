import { describe, expect, test } from 'vitest'
import type { SharedTree } from '../../accounts/src/api'
import { holding, sharedRows } from './shared-rows'

const note = (path: string, kind = 'note') => ({ id: path, path, title: path, kind, updatedAt: 1 })
const tree: SharedTree = {
  root: { id: 'Analysis II.md', path: 'Analysis II.md' },
  notes: [
    note('Analysis II.md'),
    ...[1, 2, 10, 11].flatMap((n) => [
      note(`Grundlagen${String(n)}/Grundlagen${String(n)}.md`),
      note(`Grundlagen${String(n)}/Satz.md`),
      note(`Grundlagen${String(n)}/Grundlagen${String(n)}.pages`, 'pages'),
      note(`Grundlagen${String(n)}/Grundlagen${String(n)}.pages.pdf`, 'file'),
    ]),
    note('assets/abb-niveaulinien.png', 'file'),
    note('Skript.pdf', 'file'),
    note('Lose/Notiz.md'),
    note('Lose/_index.md'),
    note('Leer/Bild.png', 'file'),
    note('.trash/Alt.md'),
    note('Board.canvas', 'canvas'),
  ],
}
const all = () => true
const names = (rows: ReturnType<typeof sharedRows>) => rows.map((row) => `${'  '.repeat(row.depth - 1)}${row.name}`)

describe('the shared tree a recipient sees (lxorb/orden-issues#1931)', () => {
  test('is nested like the owner sees it, without the files that belong to a note', () => {
    expect(names(sharedRows(tree, all))).toEqual([
      'Grundlagen1',
      '  Grundlagen1',
      '  Satz',
      'Grundlagen2',
      '  Grundlagen2',
      '  Satz',
      'Grundlagen10',
      '  Grundlagen10',
      '  Satz',
      'Grundlagen11',
      '  Grundlagen11',
      '  Satz',
      'Lose',
      '  Notiz',
      'Board',
      'Skript.pdf',
    ])
  })
  test('opens each folder note from its folder row, and only the folders asked for', () => {
    const rows = sharedRows(tree, (key) => key === 'Grundlagen2')
    expect(names(rows)).toEqual([
      'Grundlagen1',
      'Grundlagen2',
      '  Grundlagen2',
      '  Satz',
      'Grundlagen10',
      'Grundlagen11',
      'Lose',
      'Board',
      'Skript.pdf',
    ])
    const first = rows[0]
    expect(first).toMatchObject({ id: 'Grundlagen1/Grundlagen1.md', nests: true, mark: 'Grundlagen1/Grundlagen1.md' })
    expect(rows.find((row) => row.name === 'Lose')).toMatchObject({ id: 'Lose/_index.md' })
    expect(rows.find((row) => row.name === 'Board')).toMatchObject({ nests: false, mark: 'Board.canvas' })
  })
  test('keeps the order the owner arranged, and the rest after it as the owner would', () => {
    const arranged = {
      ...tree,
      arranged: { '': ['Skript.pdf', 'Grundlagen11', 'Grundlagen2'], Grundlagen2: ['Grundlagen2.pages', 'Satz.md'] },
    }
    const rows = sharedRows(arranged, (key) => key === 'Grundlagen2')
    expect(names(rows)).toEqual([
      'Skript.pdf',
      'Grundlagen11',
      'Grundlagen2',
      '  Grundlagen2',
      '  Satz',
      'Grundlagen1',
      'Grundlagen10',
      'Lose',
      'Board',
    ])
  })
  test('names the folders that lead to a note, so it is shown open', () => {
    expect(holding(tree, 'Grundlagen10/Satz.md')).toEqual(['Grundlagen10'])
    expect(holding(tree, 'Board.canvas')).toEqual([])
  })
})
