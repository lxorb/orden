import type { Entry } from '@orden/contracts'
import { afterEach, describe, expect, test } from 'vitest'
import { answeredCase } from '../../platform/src/api'
import { caughtUp, entryAt, withEntry, withMove, withoutEntry, withoutRows } from './tree-edits'
import { orderedTree } from './tree-order'
import { file, folder } from './entries'

function root(): Entry {
  return folder('/N', [folder('/N/Deep', [file('/N/Deep/inner.md')]), file('/N/a.md'), file('/N/c.md')])
}
const shape = (entry: Entry): string[] => entry.children.flatMap((child) => [child.path, ...shape(child)])
describe('the rows a space has archived, left out of the list', () => {
  test('go at any depth, and a folder takes everything under it', () => {
    const tree = root()
    const kept = withoutRows(tree, (entry) => ['/N/Deep', '/N/c.md'].includes(entry.path))
    expect(shape(kept)).toEqual(['/N/a.md'])
    expect(shape(tree)).toHaveLength(4)
  })
  test('and a tree with nothing archived in it is handed back as it was', () => {
    const tree = root()
    expect(withoutRows(tree, () => false)).toBe(tree)
  })
  test('and a branch nothing left keeps its own rows, so the list redraws only what changed', () => {
    const tree = root()
    const kept = withoutRows(tree, (entry) => entry.path === '/N/c.md')
    expect(kept.children[0]).toBe(tree.children[0])
  })
})
describe('a row put into the tree before the disk answers', () => {
  test('lands in the folder it belongs to', () => {
    expect(shape(withEntry(root(), file('/N/b.md')))).toEqual([
      '/N/Deep',
      '/N/Deep/inner.md',
      '/N/a.md',
      '/N/c.md',
      '/N/b.md',
    ])
  })
  test('a row that is already there is not doubled', () => {
    const again = withEntry(root(), file('/N/a.md'))
    expect(shape(again)).toHaveLength(shape(root()).length)
    expect(shape(again).filter((path) => path === '/N/a.md')).toEqual(['/N/a.md'])
  })
})
describe('a row taken out before the disk answers', () => {
  test('a folder takes its contents with it', () => {
    expect(shape(withoutEntry(root(), '/N/Deep'))).toEqual(['/N/a.md', '/N/c.md'])
  })
})
describe('a row renamed or moved before the disk answers', () => {
  test('a move into a folder takes the row there', () => {
    expect(shape(withMove(root(), '/N/c.md', '/N/Deep/c.md'))).toEqual([
      '/N/Deep',
      '/N/Deep/inner.md',
      '/N/Deep/c.md',
      '/N/a.md',
    ])
  })
  test('a folder is found however its accents are written, and moves whole (lxorb/orden-issues#3329)', () => {
    const [one, two] = ['/N/Cafe\u0301', '/N/Caf\u00e9']
    const tree = folder('/N', [folder(one, [file(`${one}/inner.md`)])])
    expect(shape(withMove(tree, two, '/N/Bar'))).toEqual(['/N/Bar', '/N/Bar/inner.md'])
  })
  test('a folder takes its contents along, paths and all', () => {
    const moved = withMove(root(), '/N/Deep', '/N/Shallow')
    expect(shape(moved)).toEqual(['/N/a.md', '/N/c.md', '/N/Shallow', '/N/Shallow/inner.md'])
    expect(entryAt(moved, '/N/Shallow/inner.md')?.name).toBe('inner.md')
  })
  test('a row that is not there changes nothing', () => {
    expect(shape(withMove(root(), '/N/missing.md', '/N/b.md'))).toEqual(shape(root()))
  })
})
test('finding a row at the top, deep down, and not at all', () => {
  expect(entryAt(root(), '/N/a.md')?.path).toBe('/N/a.md')
  expect(entryAt(root(), '/N/Deep/inner.md')?.path).toBe('/N/Deep/inner.md')
  expect(entryAt(root(), '/N/nope.md')).toBeNull()
  expect(entryAt(null, '/N/a.md')).toBeNull()
})
describe('the two halves together', () => {
  test('a row appended to its folder is drawn in name order where nobody arranged one', () => {
    const grown = withEntry(root(), file('/N/b.md'))
    expect(shape(orderedTree(grown, () => []))).toEqual([
      '/N/Deep',
      '/N/Deep/inner.md',
      '/N/a.md',
      '/N/b.md',
      '/N/c.md',
    ])
  })
  test('and in the order somebody arranged, where they arranged one', () => {
    const grown = withEntry(root(), file('/N/b.md'))
    const drawn = orderedTree(grown, (folder) => (folder === '/N' ? ['c.md', 'b.md'] : []))
    expect(shape(drawn)).toEqual(['/N/c.md', '/N/b.md', '/N/Deep', '/N/Deep/inner.md', '/N/a.md'])
  })
})
describe('a folder asked for in another spelling than its row has (lxorb/orden-issues#3329)', () => {
  afterEach(() => answeredCase('/N', null))
  test.each([
    ['Cafe\u0301', 'Caf\u00e9', false],
    ['Deep', 'deep', true],
  ])('%s, asked for as %s, takes a row in, lets it go and keeps it once', (held, asked, folds) => {
    answeredCase('/N', folds)
    const inner = file(`/N/${held}/inner.md`)
    const tree = folder('/N', [folder(`/N/${held}`, [inner]), folder('/N/B', [file('/N/B/b.md')]), file('/N/a.md')])
    const [from, to] = ['/N/B', `/N/${asked}/B`]
    const whole = ['/N/a.md', `/N/${held}`, inner.path, `/N/${held}/B`, `/N/${held}/B/b.md`].sort()
    expect(shape(withMove(tree, from, to)).sort()).toEqual(whole)
    expect(shape(caughtUp(caughtUp(tree, { from, to }), { from, to })).sort()).toEqual(whole)
    expect(shape(withMove(withMove(tree, from, to), to, from)).sort()).toEqual(shape(tree).sort())
    expect(shape(withoutEntry(tree, `/N/${asked}/inner.md`))).not.toContain(inner.path)
    expect(shape(withEntry(tree, file(`/N/${asked}/inner.md`))).sort()).toEqual(shape(tree).sort())
  })
  test('two folders a disk keeps apart by case stay two', () => {
    answeredCase('/N', false)
    const tree = folder('/N', [folder('/N/Deep', [file('/N/Deep/a.md')]), folder('/N/deep', [file('/N/deep/a.md')])])
    expect(shape(withoutEntry(tree, '/N/deep/a.md'))).toEqual(['/N/Deep', '/N/Deep/a.md', '/N/deep'])
  })
})
