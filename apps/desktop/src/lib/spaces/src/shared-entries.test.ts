import { describe, expect, test } from 'vitest'
import type { SharedItem, SharedTree } from '../../accounts/src/api'
import { flatRows } from '../../tree/src/api'
import { rowName } from '../../platform/src/api'
import { noteAt, sharedEntries } from './shared-entries'

const note = (path: string, kind = 'note') => ({ id: path, path, title: path, kind, updatedAt: 1 })
const item: SharedItem = {
  id: 'Analysis II.md',
  path: 'Uni/Analysis II/Analysis II.md',
  name: 'Analysis II',
  role: 'read',
  updatedAt: 1,
  owner: { name: 'Emil' },
  space: { id: 'space-1', name: 'Uni' },
}
const tree: SharedTree = {
  root: { id: 'Analysis II.md', path: 'Analysis II.md' },
  notes: [
    note('Analysis II.md'),
    ...[1, 2, 10, 11].flatMap((n) => [
      note(`Grundlagen${String(n)}/Grundlagen${String(n)}.md`),
      note(`Grundlagen${String(n)}/Satz.md`),
    ]),
    note('Grundlagen7/Grundlagen7.md'),
    note('Grundlagen7/Heft.pages', 'pages'),
    note('Grundlagen7/Heft.pages.pdf', 'file'),
    note('Grundlagen7/Lose.pages.pdf', 'file'),
    note('Grundlagen7/assets/abb.png', 'file'),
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
const names = (shown: SharedTree, open: (path: string) => boolean = all) =>
  flatRows(sharedEntries(item, shown).top, open).map(
    ({ entry, depth }) => `${'  '.repeat(depth)}${rowName(entry.name, entry.is_dir)}`,
  )

describe('the shared tree a recipient sees, as entries for the sidebar tree (lxorb/orden-issues#1955)', () => {
  test('is the shared folder with the owner nesting, without papers, attachments or hidden files', () => {
    expect(names(tree)).toEqual([
      'Analysis II',
      '  Grundlagen1',
      '    Satz',
      '  Grundlagen2',
      '    Satz',
      '  Grundlagen7',
      '    Heft',
      '    Lose.pages.pdf',
      '  Grundlagen10',
      '    Satz',
      '  Grundlagen11',
      '    Satz',
      '  Lose',
      '    Notiz',
      '  Board',
      '  Skript.pdf',
    ])
  })
  test('keeps the order the owner arranged, and the rest after it as the owner would', () => {
    const arranged = { ...tree, arranged: { '': ['Skript.pdf', 'Grundlagen11', 'Grundlagen2'] } }
    expect(names(arranged, (path) => path.endsWith('/Analysis II'))).toEqual([
      'Analysis II',
      '  Skript.pdf',
      '  Grundlagen11',
      '  Grundlagen2',
      '  Grundlagen1',
      '  Grundlagen7',
      '  Grundlagen10',
      '  Lose',
      '  Board',
    ])
  })
  test('finds the note behind each row, a folder by its folder note', () => {
    const entries = sharedEntries(item, tree)
    expect(entries.shared).toBe('shared:Analysis II.md/Analysis II')
    expect(noteAt(entries, 'shared:Analysis II.md/Analysis II')?.id).toBe('Analysis II.md')
    expect(noteAt(entries, 'shared:Analysis II.md/Analysis II/Lose')?.id).toBe('Lose/_index.md')
    expect(noteAt(entries, 'shared:Analysis II.md/Analysis II/Leer')).toBeNull()
    expect(entries.paths.get('Grundlagen2/Satz.md')).toBe('shared:Analysis II.md/Analysis II/Grundlagen2/Satz.md')
    expect(entries.inside?.children.map((one) => one.name)).not.toContain('Analysis II.md')
  })
  test('marks a notebook that holds its paper, as the owner tree does', () => {
    const entries = sharedEntries(item, tree)
    const seven = entries.folders.get('shared:Analysis II.md/Analysis II/Grundlagen7')
    expect(seven?.children.map((one) => [one.name, one.paper ?? false])).toEqual([
      ['Grundlagen7.md', false],
      ['Heft.pages', true],
      ['Lose.pages.pdf', false],
    ])
  })
  test('carries the looks the owner sees, a folder without a folder note by its own', () => {
    const looked: SharedTree = {
      ...tree,
      notes: tree.notes.map((one) =>
        one.path === 'Lose/_index.md' ? { ...one, icon: 'star', tint: 'red', bare: true } : one,
      ),
      folders: { Leer2: { icon: 'leaf' }, Grundlagen7: { icon: 'book', tint: 'green' } },
    }
    const entries = sharedEntries(item, looked)
    expect(entries.looks.get('shared:Analysis II.md/Analysis II/Lose/_index.md')).toMatchObject({
      icon: 'star',
      tint: 'red',
      bare: true,
    })
    expect(entries.looks.get('shared:Analysis II.md/Analysis II/Grundlagen7')).toEqual({ icon: 'book', tint: 'green' })
    expect([...entries.looks.keys()].some((one) => one.endsWith('/Leer2'))).toBe(false)
  })
  test('is one row and no folder for a note shared on its own', () => {
    const lone = { root: { id: 'Lone.md', path: 'Lone.md' }, notes: [note('Lone.md')] }
    const entries = sharedEntries({ ...item, id: 'Lone.md', path: 'Lone.md' }, lone)
    expect(entries.shared).toBeNull()
    expect(flatRows(entries.top, all).map(({ entry }) => entry.name)).toEqual(['Lone.md'])
  })
})
