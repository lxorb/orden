import { describe, expect, test } from 'vitest'
import type { Row, Value } from '@orden/bases'
import { noteRowOf } from '@orden/scan/rows'
import { changed } from './write'

const noteRow = (text: string) => noteRowOf({ root: '/space', name: 'Space' }, 'Plan.md', text)
describe('a property written from a view', () => {
  const note = noteRow('---\nstatus: open\n---\n# Plan\n')
  test('sets, adds and takes away keys in the front matter', () => {
    const text = '---\nstatus: open\n---\n# Plan\n'
    expect(changed(text, note, { note: { status: 'done' } })).toBe('---\nstatus: done\n---\n# Plan\n')
    expect(changed(text, note, { note: { due: { kind: 'date', iso: '2026-10-06' }, done: true } })).toBe(
      '---\nstatus: open\ndue: 2026-10-06\ndone: true\n---\n# Plan\n',
    )
    expect(changed(text, note, { note: { status: null } })).toBe('# Plan\n')
    expect(
      changed(text, note, {
        note: { due: { kind: 'date', iso: '2026-03-11', time: '00:30:00', zone: '+09:00' } },
      }),
    ).toBe('---\nstatus: open\ndue: 2026-03-11T00:30:00+09:00\n---\n# Plan\n')
    expect(
      changed(text, note, {
        note: { tags: ['a', 'b'], project: { kind: 'link', target: 'Thesis' } },
      }),
    ).toBe("---\nstatus: open\ntags: [a, b]\nproject: '[[Thesis]]'\n---\n# Plan\n")
  })
  test('writes a list of numbers, yeses and nothing bare, and words that read as one quoted', () => {
    const text = '---\nstatus: open\n---\n# Plan\n'
    expect(changed(text, note, { note: { scores: [1, 10, true, null, '2'] } })).toBe(
      "---\nstatus: open\nscores: [1, 10, true, null, '2']\n---\n# Plan\n",
    )
  })
  const listOf = (row: Row, key: string): Value[] => {
    const held = row.note[key]
    return Array.isArray(held) ? held : held === undefined ? [] : [held]
  }
  const without = (text: string, key: string, at: number) => {
    const row = noteRow(text)
    return changed(text, row, { note: { [key]: listOf(row, key).filter((_, index) => index !== at) } })
  }
  const withOne = (text: string, key: string, value: Value) => {
    const row = noteRow(text)
    return changed(text, row, { note: { [key]: [...listOf(row, key), value] } })
  }
  test('takes a member off a list and puts one on, the others exactly as the note has them', () => {
    const line = (list: string) => `---\nids: ${list}\ntitle: t\n---\n# N\n`
    const crlf = (text: string) => text.replace(/\n/g, '\r\n')
    const links = '["[[Projects/Alpha]]", "[[Beta|B]]", "[[Gamma]]"]'
    expect(without(line(links), 'ids', 1)).toBe(line('["[[Projects/Alpha]]", "[[Gamma]]"]'))
    expect(without(line('[1234567890123456789, 5, 1.10, 2.0, 007, -0]'), 'ids', 1)).toBe(
      line('[1234567890123456789, 1.10, 2.0, 007, -0]'),
    )
    expect(withOne(line('[2026-10-24, true, "x"]'), 'ids', '2026-12-01')).toBe(
      line('[2026-10-24, true, "x", 2026-12-01]'),
    )
    expect(withOne(line('a'), 'ids', 'b')).toBe(line('[a, b]'))
    expect(withOne(crlf(line('[007, "x"]')), 'ids', 'z')).toBe(crlf(line('[007, "x", z]')))
  })
  test('edits a list in a block the rows cannot draw, or refuses where that would lose what the block says', () => {
    const scalar = '---\nsummary: |\n  Line one.\n  Line two.\ntags:\n  - a\n  - 007\nafter: x\n---\n'
    expect(withOne(scalar, 'tags', 'z')).toBe(
      '---\nsummary: |\n  Line one.\n  Line two.\ntags: [a, 007, z]\nafter: x\n---\n',
    )
    for (const text of [
      '---\n# kept\ntags:\n  - a # why\n  - b\n---\n',
      '---\n# kept\ntags: [a\n---\n',
      '---\n# kept\ntags:\n  - - a\n---\n',
      '---\n# kept\ntags: [a]\ntags: [b]\n---\n',
      '---\ntags:\n  paper: A4\n---\n',
    ]) {
      expect(withOne(text, 'tags', 'z'), text).toBeNull()
    }
  })
  test('writes the list a note spells in another case, in its own spelling', () => {
    expect(withOne('---\nTags: [x, 007]\n---\nbody\n', 'tags', 'z')).toBe('---\nTags: [x, 007, z]\n---\nbody\n')
    expect(withOne('---\nTags: [x]\ntags: [y]\n---\n', 'tags', 'z')).toBe('---\nTags: [x]\ntags: [y, z]\n---\n')
  })
  test('a list the note changed since the row was read keeps that change', () => {
    const row = noteRow('---\ntags: [a, b]\n---\n')
    const now = '---\ntags: [b, c]\n---\n'
    expect(changed(now, row, { note: { tags: ['a', 'b', 'z'] } })).toBe('---\ntags: [b, c, z]\n---\n')
    expect(changed(now, row, { note: { tags: ['a'] } })).toBe('---\ntags: [c]\n---\n')
    expect(changed(now, row, { note: { tags: null } })).toBe('---\ntags: [c]\n---\n')
    const car = noteRow('---\nconstructor: [Ferrari]\n---\n')
    expect(changed('---\na: 1\n---\n', car, { note: { constructor: ['Ferrari', 'McLaren'] } })).toBe(
      '---\na: 1\nconstructor: [McLaren]\n---\n',
    )
  })
  test('what a list already has is not put on a second time, and the list stays as it was written', () => {
    const text = '---\nx:\n  - "[[Foo]]"\n  - 007\n---\n'
    expect(withOne(text, 'x', '[[Foo]]')).toBe(text)
    expect(withOne(text, 'x', '007')).toBe(text)
    expect(changed(text, noteRow('---\nx: []\n---\n'), { note: { x: ['[[Foo]]'] } })).toBe(text)
  })
  test('opens a block in a note that has none', () => {
    expect(changed('# Plan\n', note, { note: { priority: 2 } })).toBe('---\npriority: 2\n---\n# Plan\n')
  })
})
