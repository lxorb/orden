import { describe, expect, test } from 'vitest'
import { linearly } from '../../../scripts/growth'
import { appliedEdits } from './edits'
import {
  frontMatter,
  frontMatterBlock,
  frontMatterEdit,
  frontMatterEdits,
  frontMatterKeys,
  frontMatterList,
  frontMatterValue,
  isPropertyName,
  stripFrontMatter,
  writeFrontMatter,
} from './front-matter'
import keysTable from './front-matter-keys-table.json'
import table from './front-matter-table.json'
import { readProperties } from './properties'
import { writeList, writeProperty } from './property-edits'
import { renderMarkdown } from './index'

type Edit = ReturnType<typeof frontMatterEdit>
const applied = (note: string, edit: Edit) => appliedEdits(note, edit ? [edit] : [])
const set = (note: string, key: string, value: string | null) =>
  applied(note, frontMatterEdit(note, key, value === null ? null : { asWritten: value }))
const front = (body: string) => `---\n${body}\n---\nrest\n`
const windows = (note: string) => note.replaceAll('\n', '\r\n')

describe('what counts as front matter', () => {
  test.each(table as [string, boolean][])('%j is a block: %s', (note, block) => {
    expect(frontMatterBlock(note) !== null).toBe(block)
    expect(stripFrontMatter(note)).toBe(block ? note.slice(frontMatterBlock(note)?.to) : note)
  })
  test.each([
    ['---\ntitle: Hi\n---\n\nBody', 'title: Hi'],
    ['---  \ntitle: Hi\n---\n\nBody', 'title: Hi'],
    ['No front matter', null],
    ['# Title\n\n---\n\nmore', null],
    ['---\ntitle: Hi\n----\n\nBody', null],
    ['---\ntitle: Hi\n--- and more\n\nBody', null],
    ['  ---\ntitle: Hi\n---\n\nBody', null],
    ['\t---\ntitle: Hi\n---\n\nBody', null],
  ])('%j says %j', (note, said) => {
    expect(frontMatter(note)).toBe(said)
  })
  test('an indented fence inside a block scalar does not close the block', () => {
    expect(stripFrontMatter('---\ntext: |\n  a\n  ---\n  b\n---\nrest')).toBe('rest')
  })
  test('the words between two rules stay on the page and out of a writer', () => {
    const note = '---\nprose words\n---\nrest'
    expect(renderMarkdown(note)).toContain('prose words')
    expect(set(note, 'icon', 'x')).toBe(`---\nicon: x\n---\n${note}`)
    expect(frontMatterValue(note, 'prose words')).toBeNull()
  })
  test('a byte order mark stays in front of the block and out of the page', () => {
    const note = '\uFEFF---\ntitle: a\n---\nbody\n'
    expect([frontMatterValue(note, 'title'), stripFrontMatter(note)]).toEqual(['a', 'body\n'])
    expect(set(note, 'title', 'b')).toBe('\uFEFF---\ntitle: b\n---\nbody\n')
    expect(set(note, 'title', null)).toBe('\uFEFFbody\n')
  })
})

test.each([
  'Date of the first meeting held',
  'Done?',
  'No. of pages',
  'Author, editor',
  '+1',
  'Nr. der Rechnung',
  'og:title',
  'a;b',
  'x.y z',
  'Why!',
  'Last edited by whom now',
  'a/b',
  'Заголовок',
  '💰 cost',
  '1. Item',
  'One two three four five six seven eight nine',
  'k'.repeat(200),
])('a property called %s is written so that it is read back', (name) => {
  if (!isPropertyName(name)) {
    expect(frontMatterValue(`${writeFrontMatter([[name, 'x']])}\n`, name)).toBe('x')
  } else {
    let note = '# Note\n'
    for (const value of ['x', 'What we did, and why we did it.', 'Is this it, then?']) {
      note = applied(note, writeProperty(note, name, value))
      expect(frontMatterValue(note, name)).toBe(value)
    }
    note = applied(note, writeProperty(note, 'status', 'open'))
    expect(frontMatterKeys(note)).toEqual([name, 'status'])
    expect(stripFrontMatter(note)).toBe('# Note\n')
    const empty = applied(front('title: x'), writeProperty(front('title: x'), name, ''))
    expect(frontMatterKeys(empty)).toEqual(['title', name])
    expect(frontMatterBlock(set(front(`title: x\n${name}: 2`), 'title', null))).not.toBeNull()
    expect(frontMatterBlock(`${writeFrontMatter([[name, 'What we did, and why we did it.']])}\n`)).not.toBeNull()
  }
})

describe('reading', () => {
  test.each([
    ['title: "Field Notes"\nauthor: Ada', 'title', 'Field Notes'],
    ['title: "Field Notes"\nauthor: Ada', 'author', 'Ada'],
    ['export:\n  paper: A5', 'paper', null],
    ['title: a', 'missing', null],
    ['icon:', 'icon', null],
    ['title: a # note', 'title', 'a'],
    ["title: 'a # b' # note", 'title', 'a # b'],
    ['title: a#b', 'title', 'a#b'],
    ['icon: # none yet', 'icon', null],
  ])('in %j, %s is %j', (body, key, value) => {
    expect(frontMatterValue(front(body), key)).toBe(value)
    expect(frontMatterValue(windows(front(body)), key)).toBe(value)
  })
  test.each([
    ['tags: [One, Two]', ['One', 'Two']],
    ['tags:\n  - One\n  - Two', ['One', 'Two']],
    ['tags:\n- One\n-\n- "two"', ['One', 'two']],
    ['tags: One', ['One']],
    ['tags: ["One", \'Two\']', ['One', 'Two']],
    ['tags:\n  - "Foo # bar" # old\n  - Foo # old name', ['Foo # bar', 'Foo']],
    ['tags: [a, "b #c"] # mine', ['a', 'b #c']],
    ['tags:\n  - One\ntitle: Not one\n', ['One']],
    ['tags: [\n  work,\n  "b, c",\n]\nz: 1', ['work', 'b, c']],
    ['tags: [ # mine\n  a, # one\n  b\n]', ['a', 'b']],
    ['tags: [draft\nz: 1', ['[draft']],
    ['tags: "a"\nz: "b"', ['a']],
    ["tags: ['Doe, Jane',\n  Other]", ['Doe, Jane', 'Other']],
    ["tags:\n  - 'Rock ''n'' Roll'\n  - \"Say \\\"hi\\\"\"", ["Rock 'n' Roll", 'Say "hi"']],
    ['tags: "one \n  two"', ['one two']],
    ['"tags": [A]', ['A']],
    ['TAGS: [X]', ['X']],
    ['Tags: [X]\ntags: [Y]', ['Y']],
    ['title: A note', []],
    ['tags:', []],
    ['tags: []', []],
    ['export:\n  tags: [One]', []],
  ])('the list in %j is %j', (body, items) => {
    expect(frontMatterList(front(body), 'tags')).toEqual(items)
    expect(frontMatterList(windows(front(body)), 'tags')).toEqual(items)
  })
  test('the keys are those of the top level, as written, and never a line inside a value', () => {
    expect(frontMatterKeys(front('title: Trip\naliases:\n  - One\n# a note\nDue date: soon'))).toEqual([
      'title',
      'aliases',
      'Due date',
    ])
    expect(frontMatterKeys(front('title: "a\nstatus: b"\nz: 1'))).toEqual(['title', 'z'])
    expect(frontMatterKeys('Words: no\n')).toEqual([])
    expect(frontMatterList('Words.\n', 'tags')).toEqual([])
  })
  test('a block of lists nobody closed is read in one pass', () => {
    const unclosed = (size: number) => front(Array.from({ length: size }, (_, at) => `k${at}: [a`).join('\n'))
    linearly((size) => frontMatterKeys(unclosed(size)), 4000)
  })
})

test.each(keysTable as [string, [string, string[]][]][])(
  '%j says %j, and still does when one is changed',
  (note, said) => {
    const read = (text: string) => frontMatterKeys(text).map((key) => [key, frontMatterList(text, key)])
    expect(read(note)).toEqual(said)
    expect(read(set(note, 'added', 'x'))).toEqual([...said, ['added', ['x']]])
    for (const [name] of said) {
      const others = said.filter(([key]) => key !== name)
      expect(read(set(note, name, 'x'))).toEqual(said.map(([key, items]) => [key, key === name ? ['x'] : items]))
      expect(read(set(note, name, null))).toEqual(others)
    }
  },
)
test('a note whose properties are all indented has rows like any other (#2559)', () => {
  const note = front('  two: 3\n  tags:\n    - a')
  expect(readProperties(note)?.map((row) => [row.key, row.items])).toEqual([
    ['two', []],
    ['tags', ['a']],
  ])
  const written = applied(note, writeList(note, 'tags', ['a', { asWritten: "'#b'", block: true }]))
  expect(written).toBe(front("  two: 3\n  tags:\n    - a\n    - '#b'"))
})
test('a property that would not read back is not written', () => {
  expect(frontMatterEdit(front('{one: 1}'), 'two', '2')).toBeNull()
})

describe('setting a key', () => {
  test.each([
    ['icon: rocket\ntitle: Plan', 'icon', 'icon: new\ntitle: Plan'],
    ['title: Plan\ntags: [work]', 'icon', 'title: Plan\ntags: [work]\nicon: new'],
    ['title: a # note', 'title', 'title: new # note'],
    ['日期: a', '日期', '日期: new'],
    ['due date: a\n# note', 'due date', 'due date: new\n# note'],
    ['Größe: a\n# note', 'Größe', 'Größe: new\n# note'],
    ['1st: a\n# note', '1st', '1st: new\n# note'],
    ['a.b: a\n# note', 'a.b', 'a.b: new\n# note'],
    ['title: a\ntags:\n  - x\n  - y', 'tags', 'title: a\ntags: new'],
    ['a: |\n  first\n\n  second\nz: 1', 'a', 'a: new\nz: 1'],
    ['tags: [\n  a,\n  b,\n]\nz: 1', 'tags', 'tags: new\nz: 1'],
    ['title: "a\nb"\nz: 1', 'title', 'title: new\nz: 1'],
    ['title: "a\nz: b"\nz: 1', 'z', 'title: "a\nz: b"\nz: new'],
    ['title: [draft\nz: 1', 'title', 'title: new\nz: 1'],
    ['title: "Foo\nz: 1', 'title', 'title: new\nz: 1'],
    ["note: it's\nz: 1", 'note', 'note: new\nz: 1'],
    ['a: [1, 2]\nz: 1', 'a', 'a: new\nz: 1'],
    ["a: 'x'\nb: 'y'", 'a', "a: new\nb: 'y'"],
    ['a: "x" and more\nb: "y"', 'a', 'a: new\nb: "y"'],
    ['a: [b] # [c\nz: 1', 'a', 'a: new # [c\nz: 1'],
    ['a: |\n  [x\nz: 1', 'a', 'a: new\nz: 1'],
    ['a:\n  - [x]\n  - y\nz: 1', 'a', 'a: new\nz: 1'],
    ['a: x\n  y\nz: 1', 'a', 'a: new\nz: 1'],
  ])('in %j, %s leaves %j', (body, key, after) => {
    expect(set(front(body), key, 'new')).toBe(front(after))
    expect(set(windows(front(body)), key, 'new')).toBe(windows(front(after)))
  })
  test.each(['# Plan\n\nwords\n', ''])('opens a block on %j', (note) => {
    expect(set(note, 'icon', 'rocket')).toBe(`---\nicon: rocket\n---\n${note}`)
    expect(set(`\r\n${note}`, 'icon', 'rocket')).toBe(`---\r\nicon: rocket\r\n---\r\n\r\n${note}`)
  })
  test.each([
    ['icon: rocket', 'icon', 'rocket', false],
    ['icon: "rocket"', 'icon', 'rocket', false],
    ["status: 'yes'", 'status', 'yes', false],
    ['status: "yes"', 'status', 'yes', false],
    ['status: yes', 'status', 'yes', true],
    ['done: "true"', 'done', true, true],
    ["count: '3'", 'count', 3, true],
  ])('over %j, %s as %s is written: %s', (body, key, value, written) => {
    expect(frontMatterEdit(front(body), key, value) !== null).toBe(written)
  })
  test('several at once are one edit, and none where the note says it all', () => {
    const icon = (name: string | null, colour: string | null) => [
      ['icon', name] as const,
      ['icon-color', colour] as const,
    ]
    const all = (note: string, keys: ReturnType<typeof icon>) => applied(note, frontMatterEdits(note, keys))
    expect(all('# Plan\n', icon('a', 'b'))).toBe('---\nicon: a\nicon-color: b\n---\n# Plan\n')
    expect(all(front('title: Plan'), icon('a', 'b'))).toBe(front('title: Plan\nicon: a\nicon-color: b'))
    expect(all(front('icon: x'), icon('a', 'b'))).toBe(front('icon: a\nicon-color: b'))
    expect(all(front('icon: a\nicon-color: b'), icon(null, null))).toBe('rest\n')
    expect(frontMatterEdits(front('icon: a\nicon-color: b'), icon('a', 'b'))).toBeNull()
    expect(frontMatterEdits('# Plan\n', icon(null, null))).toBeNull()
  })
})

describe('taking a key away', () => {
  test.each([
    ['title: Plan\nicon: x\ntags: [work]', 'icon', 'title: Plan\ntags: [work]'],
    ['title: a\ntags:\n  - x\n  - y', 'tags', 'title: a'],
    ['tags:\n- x\n- y\ntitle: a', 'tags', 'title: a'],
    ['a: short\nnotes: |\n  first\n\n  second\nz: 1', 'notes', 'a: short\nz: 1'],
    ['notes: |\n  first\n\nz: 1', 'notes', '\nz: 1'],
    ['tags: [\n  a,\n  b,\n]\nz: 1', 'tags', 'z: 1'],
    ['title: "a\nb"\nz: 1', 'title', 'z: 1'],
    ['title: x\n# about\nz: 1', 'title', '# about\nz: 1'],
    ['title: x\n# keep me', 'title', 'title:\n# keep me'],
    ['title: x\nsome words', 'title', 'title:\nsome words'],
    ['title: [\n  a,\n]\n# c', 'title', 'title:\n# c'],
  ])('from %j, %s leaves %j, and is then gone', (body, key, after) => {
    expect(set(front(body), key, null)).toBe(front(after))
    expect(set(windows(front(body)), key, null)).toBe(windows(front(after)))
    expect(frontMatterBlock(front(after))).not.toBeNull()
    expect(frontMatterEdit(front(after), key, null)).toBeNull()
  })
  test('the last one takes the block and the blank lines after it', () => {
    expect(set('---\nicon: x\n---\n\n# Plan\n', 'icon', null)).toBe('# Plan\n')
    expect(set('---\r\nicon: x\r\n---\r\n\r\n# Plan\r\n', 'icon', null)).toBe('# Plan\r\n')
    expect(set('---\nicon: x\n---\n', 'icon', null)).toBe('')
    expect(frontMatterEdit('# Plan\n', 'icon', null)).toBeNull()
  })
})

describe('writing a block', () => {
  test.each([
    [
      [
        ['date', '2026-01-02'],
        ['tags', ['work', 'a/b']],
      ],
      '---\ndate: 2026-01-02\ntags: [work, a/b]\n---',
    ],
    [
      [
        ['pages', 412],
        ['read', true],
        ['code', '412'],
      ],
      "---\npages: 412\nread: true\ncode: '412'\n---",
    ],
    [[['tags', []]], '---\ntags: []\n---'],
    [[], ''],
    [[['title', 'Fine\n---\n\n<img src=x>']], '---\ntitle: Fine --- <img src=x>\n---'],
  ] as [Parameters<typeof writeFrontMatter>[0], string][])('%j is %j', (rows, written) => {
    expect(writeFrontMatter(rows)).toBe(written)
  })
  test('what is written is read back as what was given', () => {
    const note = `${writeFrontMatter([
      ['source', 'https://site.example/a?b=1#c'],
      ['title', "It's: here"],
      ['tags', ['work', 'two words']],
    ])}\n\n# One\n`
    expect(['source', 'title'].map((key) => frontMatterValue(note, key))).toEqual([
      'https://site.example/a?b=1#c',
      "It's: here",
    ])
    expect(frontMatterList(note, 'tags')).toEqual(['work', 'two words'])
    expect(stripFrontMatter(note)).toBe('\n# One\n')
  })
})
