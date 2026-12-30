import type { Entry } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  Arranged,
  entryAt,
  flatRows,
  folderNote,
  orderedTree,
  rowIds,
  withEntry,
  withMove,
  withoutEntry,
  withoutPictureFolders,
} from '../src/api'

const file = (path: string, modified = 0): Entry => ({
  name: path.split('/').at(-1) ?? path,
  path,
  is_dir: false,
  modified,
  created: modified,
  children: [],
})
const folder = (path: string, children: Entry[]): Entry => ({
  ...file(path),
  is_dir: true,
  children,
})
const space = (): Entry =>
  folder('/s', [
    file('/s/b.md', 2),
    folder('/s/Trip', [file('/s/Trip/Trip.md'), file('/s/Trip/plan.md')]),
    file('/s/a.md', 1),
  ])
describe('the tree of a space', () => {
  test('is ordered by name with folders first, and kept as it was when nothing moves', () => {
    const tree = space()
    const ordered = orderedTree(tree, () => [])
    expect(ordered.children.map((one) => one.name)).toEqual(['Trip', 'a.md', 'b.md'])
    expect(orderedTree(ordered, () => [])).toBe(ordered)
  })
  test('takes a new entry, a move and a removal without changing the tree it was given', () => {
    const tree = space()
    const added = withEntry(tree, file('/s/Trip/map.md'))
    expect(entryAt(added, '/s/Trip/map.md')?.name).toBe('map.md')
    expect(entryAt(tree, '/s/Trip/map.md')).toBeNull()
    const moved = withMove(added, '/s/a.md', '/s/Trip/a.md')
    expect(entryAt(moved, '/s/Trip/a.md')).not.toBeNull()
    expect(entryAt(moved, '/s/a.md')).toBeNull()
    expect(entryAt(withoutEntry(moved, '/s/Trip'), '/s/Trip/plan.md')).toBeNull()
  })
  test('shows a folder note as its folder, and lists the rest when the folder is open', () => {
    const tree = orderedTree(space(), () => [])
    const trip = entryAt(tree, '/s/Trip')
    expect(trip && folderNote(trip)?.path).toBe('/s/Trip/Trip.md')
    const rows = flatRows(tree, (path) => path === '/s/Trip').map((row) => row.entry.path)
    expect(rows).toEqual(['/s/Trip', '/s/Trip/plan.md', '/s/a.md', '/s/b.md'])
  })
  test('gives every row an id that follows it through a move', () => {
    const id = rowIds.idOf('/s/Trip/plan.md')
    expect(rowIds.idOf('/s/Trip/plan.md')).toBe(id)
    rowIds.moved('/s/Trip', '/s/Away')
    expect(rowIds.peek('/s/Away/plan.md')).toBe(id)
    rowIds.gone('/s/Away')
    expect(rowIds.peek('/s/Away/plan.md')).toBeUndefined()
  })
})
describe('a folder that holds only pictures', () => {
  test('is left out at any depth, and one that lists anything, was not read or has another name is not', () => {
    const assets = (at: string, children: Entry[] = []) => folder(`${at}/assets`, children)
    const unread = { ...assets('/s/Shared'), unlisted: true }
    const tree = folder('/s', [
      assets('/s'),
      folder('/s/Empty', []),
      folder('/s/Papers', [assets('/s/Papers', [file('/s/Papers/assets/a.pdf')])]),
      folder('/s/Shared', [unread]),
      folder('/s/Work', [assets('/s/Work'), file('/s/Work/a.md')]),
      file('/s/b.md'),
    ])
    const paths = (one: Entry): string[] => one.children.flatMap((child) => [child.path, ...paths(child)])
    expect(paths(withoutPictureFolders(tree))).toEqual(
      paths(tree).filter((path) => !['/s/assets', '/s/Work/assets'].includes(path)),
    )
  })
})
function inMemory() {
  vi.useFakeTimers()
  vi.stubGlobal('window', new EventTarget())
}
function outOfMemory() {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
}
describe('a move the tree shows before the disk has it', () => {
  beforeEach(inMemory)
  afterEach(outOfMemory)
  test('keeps an arranged row in its place however often it is told, and takes it back where it was', () => {
    const arranged = new Arranged(() => '/s')
    arranged.set('/s', ['b.md', 'a.md', 'c.md'])
    arranged.set('/s/Box', ['two.md', 'one.md'])
    for (let told = 0; told < 2; told++) {
      arranged.moved('/s/a.md', '/s/z.md', '/s')
      arranged.moved('/s/Box', '/s/Crate', '/s')
    }
    expect(arranged.listOf('/s')).toEqual(['b.md', 'z.md', 'c.md'])
    expect(arranged.listOf('/s/Crate')).toEqual(['two.md', 'one.md'])
    arranged.moved('/s/z.md', '/s/a.md', '/s')
    arranged.moved('/s/Crate', '/s/Box', '/s')
    expect(arranged.listOf('/s')).toEqual(['b.md', 'a.md', 'c.md'])
    expect(arranged.listOf('/s/Box')).toEqual(['two.md', 'one.md'])
  })
})
