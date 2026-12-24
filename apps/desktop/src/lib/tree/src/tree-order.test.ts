import type { Entry } from '@orden/contracts'
import { describe, expect, test } from 'vitest'
import {
  byName,
  movedTo,
  ordered,
  orderedTree,
  placedBeside,
  renamedIn,
  shownNames,
  stepped,
  trimmed,
} from './tree-order'

function file(name: string, times: { modified?: number; created?: number } = {}): Entry {
  return {
    name,
    path: `/s/${name}`,
    is_dir: false,
    modified: times.modified ?? 0,
    created: times.created ?? 0,
    children: [],
  }
}
function folder(name: string, children: Entry[] = []): Entry {
  return { ...file(name), path: `/s/${name}`, is_dir: true, children }
}
const names = (entries: readonly Entry[]) => entries.map((one) => one.name)
describe('comparing two names the way a reader reads them', () => {
  test('counts the digits in a name rather than spelling them', () => {
    expect([...['Note 10', 'Note 2', 'Note 1'].sort(byName)]).toEqual(['Note 1', 'Note 2', 'Note 10'])
  })
  test('ignores the case of the first letter', () => {
    expect([...['beta.md', 'Alpha.md'].sort(byName)]).toEqual(['Alpha.md', 'beta.md'])
  })
  test('still answers for two names that differ only in case, so an order is stable', () => {
    expect(byName('a.md', 'A.md')).not.toBe(0)
    expect(byName('a.md', 'A.md')).toBe(-byName('A.md', 'a.md'))
  })
  test('answers nothing only for the same name twice', () => {
    expect(byName('a.md', 'a.md')).toBe(0)
  })
})
describe('the order somebody arranged', () => {
  const tree = [file('b.md'), file('a.md'), file('c.md')]
  test('follows the list', () => {
    expect(names(ordered(tree, ['c.md', 'a.md']))).toEqual(['c.md', 'a.md', 'b.md'])
  })
  test('puts a name the list has not heard of at the end, in name order', () => {
    const four = [...tree, file('d.md')]
    expect(names(ordered(four, ['c.md']))).toEqual(['c.md', 'a.md', 'b.md', 'd.md'])
  })
  test('is name order for a folder nobody has arranged', () => {
    expect(names(ordered(tree, []))).toEqual(['a.md', 'b.md', 'c.md'])
  })
  test('ignores a name the folder no longer holds', () => {
    expect(names(ordered(tree, ['gone.md', 'c.md']))).toEqual(['c.md', 'a.md', 'b.md'])
  })
  test('lets a note sit above a folder', () => {
    const mixed = [folder('Two'), file('b.md'), folder('One'), file('a.md')]
    expect(names(ordered(mixed, ['b.md', 'Two']))).toEqual(['b.md', 'Two', 'One', 'a.md'])
  })
  test('but a name nobody arranged still falls where it was, which is folders first', () => {
    const mixed = [folder('Two'), file('b.md'), folder('One'), file('a.md')]
    expect(names(ordered(mixed, ['a.md']))).toEqual(['a.md', 'One', 'Two', 'b.md'])
  })
})
describe('a name the tree no longer knows by that name', () => {
  test('a rename keeps the place it was arranged into', () => {
    expect(renamedIn(['c.md', 'a.md'], 'c.md', 'zebra.md')).toEqual(['zebra.md', 'a.md'])
  })
  test('a rename onto a name the list already holds leaves one of them', () => {
    expect(renamedIn(['c.md', 'a.md'], 'c.md', 'a.md')).toEqual(['a.md'])
  })
  test('a name nothing arranged is nothing to rewrite', () => {
    expect(renamedIn(['c.md'], 'a.md', 'b.md')).toBeNull()
  })
})
describe('the whole tree in the order it is read in', () => {
  test('every folder of it, however deep', () => {
    const tree = folder('s', [folder('Work', [file('b.md'), file('a.md')]), file('z.md'), file('c.md')])
    const out = orderedTree(tree, () => [])
    expect(names(out.children)).toEqual(['Work', 'c.md', 'z.md'])
    expect(names(out.children[0]?.children ?? [])).toEqual(['a.md', 'b.md'])
  })
  test('asks for the arranged names under the folder that holds them', () => {
    const tree = folder('s', [folder('Work', [file('b.md'), file('a.md')])])
    const asked: string[] = []
    orderedTree(tree, (path) => {
      asked.push(path)
      return []
    })
    expect(asked).toEqual(['/s/s', '/s/Work'])
  })
  test('answers the same tree back where nothing about the order is a question', () => {
    const tree = folder('s', [file('a.md'), file('b.md')])
    expect(orderedTree(tree, () => [])).toEqual(tree)
  })
})
describe('what a folder keeps of the order it is drawn in', () => {
  const three = [file('a.md'), file('b.md'), file('c.md')]
  const mixed = [folder('A'), folder('B'), file('a.md'), file('b.md')]
  test.each([
    ['nothing while the order is the one it would have read in anyway', 'abc', ['a.md', 'b.md', 'c.md'], []],
    ['only as far as somebody actually arranged', 'abc', ['c.md', 'a.md', 'b.md'], ['c.md']],
    ['the whole of a reversed order', 'abc', ['c.md', 'b.md', 'a.md'], ['c.md', 'b.md']],
    ['nothing where the folders lead, as they already were', 'mixed', ['A', 'B', 'a.md', 'b.md'], []],
    ['the note somebody put above the folders', 'mixed', ['a.md', 'A', 'B', 'b.md'], ['a.md']],
  ])('%s', (_, which, order, kept) => {
    expect(trimmed(which === 'abc' ? three : mixed, order)).toEqual(kept)
  })
  test('what it keeps draws the order it was given', () => {
    const four = [file('a.md'), file('b.md'), file('c.md'), file('d.md')]
    const want = ['c.md', 'a.md', 'b.md', 'd.md']
    expect(shownNames(four, trimmed(four, want))).toEqual(want)
  })
  test('and the same where a note sits between two folders', () => {
    const want = ['A', 'a.md', 'B', 'b.md']
    expect(shownNames(mixed, trimmed(mixed, want))).toEqual(want)
  })
})
describe('a row put somewhere by hand', () => {
  const four = ['a.md', 'b.md', 'c.md', 'd.md']
  test.each([
    ['lands above the row it was dropped on', ['d.md'], 1, ['a.md', 'd.md', 'b.md', 'c.md']],
    ['lands below it', ['a.md'], 3, ['b.md', 'c.md', 'a.md', 'd.md']],
    ['takes the whole selection, in list order', ['d.md', 'b.md'], 0, ['b.md', 'd.md', 'a.md', 'c.md']],
    ['goes to the end for an index past it', ['a.md'], 99, ['b.md', 'c.md', 'd.md', 'a.md']],
    ['changes nothing landing where it already was', ['b.md'], 1, four],
    ['ignores a name the list does not hold', ['gone.md'], 0, four],
  ])('%s', (_, moving, at, order) => {
    expect(movedTo(four, moving, at)).toEqual(order)
  })
})
describe('dropping a row beside another', () => {
  const children = [folder('Deep'), file('a.md'), file('b.md'), file('c.md')]
  test('above the row it was dropped on', () => {
    expect(placedBeside(children, [], ['c.md'], 'a.md', false)).toEqual(['Deep', 'c.md'])
  })
  test('below it, and the list runs only as far as the move reached', () => {
    expect(placedBeside(children, [], ['a.md'], 'b.md', true)).toEqual(['Deep', 'b.md'])
    expect(shownNames(children, ['Deep', 'b.md'])).toEqual(['Deep', 'b.md', 'a.md', 'c.md'])
  })
  test('a folder dropped among the notes stays where it was dropped', () => {
    expect(shownNames(children, placedBeside(children, [], ['Deep'], 'b.md', true))).toEqual([
      'a.md',
      'b.md',
      'Deep',
      'c.md',
    ])
  })
  test('and a note dropped above the folder stays above it', () => {
    expect(shownNames(children, placedBeside(children, [], ['c.md'], 'Deep', false))).toEqual([
      'c.md',
      'Deep',
      'a.md',
      'b.md',
    ])
  })
})
describe('one step with a key', () => {
  const three = ['a.md', 'b.md', 'c.md']
  test.each([
    ['up', three, 'c.md', -1, ['a.md', 'c.md', 'b.md']],
    ['down', three, 'a.md', 1, ['b.md', 'a.md', 'c.md']],
    ['nothing off the top', three, 'a.md', -1, null],
    ['nothing off the bottom', three, 'c.md', 1, null],
    ['nothing for a name the list does not hold', three, 'gone.md', 1, null],
    ['over a folder as readily as over a note', ['Deep', 'a.md'], 'a.md', -1, ['a.md', 'Deep']],
  ])('%s', (_, names, name, by, order) => {
    expect(stepped(names, name, by)).toEqual(order)
  })
})
