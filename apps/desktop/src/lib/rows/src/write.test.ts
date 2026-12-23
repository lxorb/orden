import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { lineOfTask, type Row, type Value } from '@orden/bases'
import { readTask } from '@orden/markdown/task-line'
import { rowsOf } from '@orden/bases/rows'
import { scanNote } from '@orden/scan/note'
import { scanRows } from '@orden/bases/scan'
import { changed } from './write'

const rowsFor = (text: string): Row[] =>
  rowsOf({ root: '/space', name: 'Space' }, { ...scanNote('Plan.md', text), ...scanRows(text), stamp: null })
const noteRow = (text: string) => {
  const [found] = rowsFor(text)
  if (!found) throw new Error('no note row')
  return found
}
const taskRow = (text: string, words: string) => {
  const found = rowsFor(text).find((row) => row.task?.text === words)
  if (!found) throw new Error(`no task ${words}`)
  return found
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 9, 7, 10, 0))
})
afterEach(() => {
  vi.useRealTimers()
})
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
describe('a task field written from a view', () => {
  const text = '# Plan\n- [ ] Call the bank 📅 2026-10-06\n- [ ] Water the plants\n'
  test('changes only the characters of its own line', () => {
    const row = taskRow(text, 'Call the bank')
    const after = changed(text, row, { task: { due: '2026-10-08' } })
    expect(after).toBe('# Plan\n- [ ] Call the bank 📅 2026-10-08\n- [ ] Water the plants\n')
  })
  test('finds its line again where lines above it moved, by its words', () => {
    const row = taskRow(text, 'Water the plants')
    const moved = `Two new lines\nabove it\n${text}`
    const after = changed(moved, row, { task: { priority: 1 } }) ?? ''
    expect(readTask(after.split('\n')[4] ?? '')?.priority).toBe(1)
    expect(lineOfTask(moved, row.anchor ?? { line: 0, hash: '' })?.from).toBe(moved.indexOf('- [ ] Water'))
  })
  test('writes nothing for a task that is no longer there', () => {
    const row = taskRow(text, 'Call the bank')
    expect(changed('# Plan\n- [ ] Something else\n', row, { task: { done: true } })).toBeNull()
  })
  test('ticks the way the engine ticks: no done date in its words, and a recurring task comes back above', () => {
    const plants = '- [ ] Water the plants 🔁 every 3 days 📅 2026-10-06\n'
    expect(changed(plants, taskRow(plants, 'Water the plants'), { task: { done: true } })).toBe(
      '- [ ] Water the plants 🔁 every 3 days 📅 2026-10-09\n' +
        '- [x] Water the plants 🔁 every 3 days 📅 2026-10-06\n',
    )
  })
  test('opens a done task again, its done date taken off', () => {
    const done = '- [x] Go ✅ 2026-10-01\n'
    expect(changed(done, taskRow(done, 'Go'), { task: { done: false } })).toBe('- [ ] Go\n')
  })
  test('a field and the tick in one change', () => {
    const go = '- [ ] Go\n'
    expect(changed(go, taskRow(go, 'Go'), { task: { done: true, priority: 1 } })).toBe('- [x] Go 🔺\n')
  })
  test('keeps the line break a Windows file wrote', () => {
    const crlf = text.replace(/\n/g, '\r\n')
    const row = taskRow(text, 'Call the bank')
    expect(changed(crlf, row, { task: { scheduled: '2026-10-05' } })?.split('\r\n')).toHaveLength(4)
  })
})
