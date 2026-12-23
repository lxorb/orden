import { describe, expect, test } from 'vitest'
import { readProperties } from './properties'
import { withItem, withoutItem, writeList, writeProperty, writtenList } from './property-edits'

const NOTE = '---\ntitle: A note\ndone: false\ncount: 3\ntags: [one, two]\n---\n\nWords.\n'
const applied = (source: string, edit: { from: number; to: number; insert: string } | null) =>
  edit === null ? source : source.slice(0, edit.from) + edit.insert + source.slice(edit.to)
const rowOf = (note: string, key: string) => {
  const row = readProperties(note)?.find((one) => one.key === key)
  if (!row) throw new Error(`no ${key} in ${note}`)
  return row
}
const typed = (note: string, key: string, value: string) =>
  applied(note, writeProperty(note, key, value, rowOf(note, key).kind))
const gone = (note: string, key: string) => applied(note, writeProperty(note, key, null))
const listed = (note: string, key: string, items: string[]) => applied(note, writeList(note, key, items))
const added = (note: string, key: string, chip: string) =>
  applied(note, writeList(note, key, withItem(rowOf(note, key), chip) ?? []))
const taken = (note: string, key: string, chip: string) =>
  applied(note, writeList(note, key, withoutItem(rowOf(note, key), chip) ?? []))

describe('a value typed into a row', () => {
  test.each([
    [NOTE, 'title', 'Another', NOTE.replace('A note', 'Another')],
    [NOTE, 'title', 'A note', NOTE],
    [NOTE, 'title', 'true', NOTE.replace('A note', "'true'")],
    [NOTE, 'done', 'true', NOTE.replace('false', 'true')],
    [NOTE, 'count', '42', NOTE.replace('3', '42')],
    ['---\nTitle: a\ntitle: b\n---\n', 'title', 'c', '---\nTitle: a\ntitle: c\n---\n'],
    ["---\nzip: '007'\n---\n", 'zip', '0071', "---\nzip: '0071'\n---\n"],
    ['---\nflag: "true"\n---\n', 'flag', 'false', "---\nflag: 'false'\n---\n"],
    ['---\r\ntitle: a\r\nz:\r\n  - x\r\n---\r\n', 'title', 'b', '---\r\ntitle: b\r\nz:\r\n  - x\r\n---\r\n'],
  ])('%j with %s as %j', (note, key, value, after) => {
    expect(typed(note, key, value)).toBe(after)
  })
  test('over a list leaves none of its items behind', () => {
    const note = '---\ntitle: a\ntags:\n  - x\n  - y\n---\nbody\n'
    expect(applied(note, writeProperty(note, 'tags', 'z'))).toBe('---\ntitle: a\ntags: z\n---\nbody\n')
  })
  test('cannot end the block it is written into', () => {
    const written = typed(NOTE, 'title', 'one\n---\nnot the note')
    expect(written.split('\n').filter((line) => line.trim() === '---')).toHaveLength(2)
    expect(readProperties(written)).toHaveLength(4)
    expect(written.endsWith('Words.\n')).toBe(true)
  })
})
test.each([
  [NOTE, 'count', NOTE.replace('count: 3\n', '')],
  [NOTE, 'missing', NOTE],
  ['---\nTitle: a\ntitle: b\n---\n', 'Title', '---\ntitle: b\n---\n'],
  ['---\na: A\ntags:\n  - one\n  - two\nz: 1\n---\nWords.\n', 'tags', '---\na: A\nz: 1\n---\nWords.\n'],
  ['---\ntitle: A\n---\n\nWords.\n', 'title', 'Words.\n'],
  ['---\r\ntitle: A\r\ndone: true\r\n---\r\nWords.\r\n', 'title', '---\r\ndone: true\r\n---\r\nWords.\r\n'],
])('%j without %s', (note, key, after) => {
  expect(gone(note, key)).toBe(after)
})
describe('a list', () => {
  test.each([
    [['one', 'two'], '[one, two]'],
    [[], '[]'],
    [['one, two'], "['one, two']"],
    [[1, 2.5, -3, true, false, null, 'one'], '[1, 2.5, -3, true, false, null, one]'],
    [['1', 'true', 'null', '~', ''], "['1', 'true', 'null', '~', '']"],
  ])('%j is %s', (items, words) => {
    expect(writtenList(items)).toBe(words)
  })
  test.each([
    [NOTE, 'tags', [], NOTE.replace('[one, two]', '[]')],
    [NOTE, 'aliases', ['other'], NOTE.replace('two]\n', 'two]\naliases: [other]\n')],
    ['---\ntags:\n  - one\n  - two\nz: 1\n---\n', 'tags', ['one'], '---\ntags: [one]\nz: 1\n---\n'],
    ['---\r\na: 1\r\ntags:\r\n  - x\r\n---\r\nb\r\n', 'tags', ['z'], '---\r\na: 1\r\ntags: [z]\r\n---\r\nb\r\n'],
    ['---\nTags:\n  - x\n  - y\nz: 1\n---\n', 'tags', ['x', 'z'], '---\nTags: [x, z]\nz: 1\n---\n'],
  ])('%j with %s as %j', (note, key, items, after) => {
    expect(listed(note, key, items)).toBe(after)
  })
  test('gives back the items it was given', () => {
    const items = ['a, b', "It's, here", '#x', 'a: b', '007', 'null']
    expect(rowOf(listed(NOTE, 'tags', items), 'tags').items).toEqual(items)
  })
})
describe('a chip', () => {
  test.each([
    ['three', 'three'],
    ['3', '3'],
    ['-2.5', '-2.5'],
    ['true', 'true'],
    ['007', "'007'"],
    ['1e3', "'1e3'"],
    ['yes', "'yes'"],
    ['null', "'null'"],
    ['True', "'True'"],
    ['a: b', "'a: b'"],
    ['#x', "'#x'"],
  ])('typed as %s is written %s', (chip, words) => {
    expect(added(NOTE, 'tags', chip)).toBe(NOTE.replace('two]', `two, ${words}]`))
  })
  test.each([
    ['scores:\n  - 1\n  - true', 'scores: [1, true, z]'],
    ["k:\n  - 007\n  - 1.10\n  - 'x'\n  - a, b", "k: [007, 1.10, 'x', 'a, b', z]"],
    ['k:\n  - a\n  -\n  - b', 'k: [a, null, b, z]'],
    ['k:\n  - a\n  - e # note', 'k:\n  - a\n  - e # note\n  - z'],
    ['k:\n- - x\n- b', 'k:\n  - - x\n  - b\n  - z'],
    ['k:\n  - "x" # see "y"\n  - b', 'k:\n  - "x" # see "y"\n  - b\n  - z'],
    ['k: [007, "x"]\nt: t', 'k: [007, "x", z]\nt: t'],
    ['k:\n  - 007\n  - "x"\nt: t', 'k: [007, "x", z]\nt: t'],
  ])('added to %j leaves the others as written, whatever ends the lines', (block, after) => {
    const key = block.slice(0, block.indexOf(':'))
    for (const nl of ['\n', '\r\n']) {
      const lines = (words: string) => `---\n${words}\n---\n`.replaceAll('\n', nl)
      expect(added(lines(block), key, 'z')).toBe(lines(after))
    }
  })
  test.each([
    ['[1, 2, 10]', '2', '[1, 10]'],
    ["[1, '2', true, 'false', null, x, y]", 'y', "[1, '2', true, 'false', null, x]"],
    ['[1234567890123456789, 5, 1.10, 2.0, 007, -0]', '5', '[1234567890123456789, 1.10, 2.0, 007, -0]'],
    [`["a", 'b', c, "it's"]`, 'c', `["a", 'b', "it's"]`],
    ['["a, b", c]', 'c', '["a, b"]'],
    ['["a, b", c]', 'a, b', '[c]'],
  ])('off %s, %j, leaves %s', (list, chip, after) => {
    expect(taken(`---\nk: ${list}\n---\n`, 'k', chip)).toBe(`---\nk: ${after}\n---\n`)
  })
  test('there already, empty, or not there to take changes nothing', () => {
    const tags = rowOf(NOTE, 'tags')
    expect([withItem(tags, 'one'), withItem(tags, '  '), withoutItem(tags, 'three')]).toEqual([null, null, null])
  })
})
