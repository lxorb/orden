import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { fold } from './fold'
import { rule } from './take'
import { TEXT } from './wire'

type Edit = (text: Y.Text) => void
const OPEN = '# T\n\n- [ ] milk\n1. [ ] bread\n\nsee [a](b)\n- [](c)\n'
const at = (text: Y.Text, word: string) => text.toJSON().indexOf(word)
const marks =
  (word: string, ...said: string[]): Edit =>
  (text) => {
    for (const mark of said) {
      const box = at(text, `] ${word}`) - 1
      text.delete(box, 1)
      text.insert(box, mark)
    }
  }
function crossed(...edits: Edit[]) {
  return crossedIn(OPEN, ...edits)
}
function crossedIn(note: string, ...edits: Edit[]) {
  const [room, start] = [new Y.Doc(), new Y.Doc()]
  room.clientID = 1
  start.clientID = 2
  start.getText(TEXT).insert(0, note)
  Y.applyUpdate(room, Y.encodeStateAsUpdate(start))
  const ends = edits.map((edit, client) => {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(start))
    doc.clientID = 10 - client
    const sent: Uint8Array[] = []
    doc.on('update', (update: Uint8Array) => sent.push(update))
    edit(doc.getText(TEXT))
    return { doc, sent }
  })
  const heard: Uint8Array[] = []
  room.on('update', (update: Uint8Array) => heard.push(update))
  for (const { sent } of ends) for (const update of sent) rule(room, update, 'socket')
  for (const { doc } of ends) for (const update of heard) Y.applyUpdate(doc, update)
  const all = [room, ...ends.map((one) => one.doc)].map((doc) => doc.getText(TEXT).toJSON())
  expect(new Set(all).size).toBe(1)
  return all[0]
}
test('a box two people mark at once holds one mark, the one that came last (lxorb/orden-issues#2713)', () => {
  for (const word of ['milk', 'bread']) {
    for (const [one, other] of [
      [['x'], ['x']],
      [['x', ' ', 'x'], ['x']],
      [['x'], ['x', ' ', 'x']],
    ] as const) {
      const twice = crossed(marks(word, ...one), marks(word, ...other))
      expect(twice, `${word} ${one.join('')} ${other.join('')}`).toBe(OPEN.replace(`[ ] ${word}`, `[x] ${word}`))
    }
  }
  expect(crossed(marks('milk', 'x'), marks('milk', '-'), marks('milk', '/'))).toContain('- [/] milk')
  expect(crossed(marks('milk', 'x'), marks('bread', 'x'))).toContain('- [x] milk\n1. [x] bread')
})
test('what is no box, or was written by somebody who saw the other mark, stays', () => {
  const link: Edit = (text) => text.insert(at(text, '](b)'), 'c')
  expect(crossed(link, link)).toContain('see [acc](b)')
  const listed =
    (letter: string): Edit =>
    (text) =>
      text.insert(at(text, '](c)'), letter)
  expect(crossed(listed('p'), listed('q'))).toMatch(/- \[(pq|qp)\]\(c\)/)
  const both: Edit = (text) => {
    marks('milk', 'x')(text)
    text.insert(at(text, '] milk'), 'y')
  }
  expect(crossed(both)).toContain('- [xy] milk')
})
test('one person who mends a letter between brackets loses none', () => {
  const [room, mine] = [new Y.Doc(), new Y.Doc()]
  mine.on('update', (update: Uint8Array) => expect(rule(room, update, 'socket')).toBeNull())
  const text = mine.getText(TEXT)
  text.insert(0, '- []')
  text.insert(3, 'a')
  text.insert(4, 'b')
  text.delete(4, 1)
  text.insert(4, 'c')
  expect(room.getText(TEXT).toJSON()).toBe('- [ac]')
})
const NOTE = `---
status: Todo
due: 2026-12-25
done: false
blank:
tags: [home, foo]
list:
  - foo
title: A plan
---
Todo
`
const turned =
  (...steps: [string, string][]): Edit =>
  (text) => {
    for (const [was, now] of steps) {
      const held = text.toJSON()
      const edit = fold(held, held.replace(was, now))
      if (edit?.to) text.delete(edit.from, edit.to - edit.from)
      if (edit) text.insert(edit.from, edit.insert)
    }
  }
test.each([
  ['status: Todo', 'status: Doing', 'status: Done'],
  ['due: 2026-12-25', 'due: 2026-12-31', 'due: 2026-12-24'],
  ['done: false', 'done: true', 'done: true'],
  ['blank:', 'blank: 1', 'blank: 12'],
  ['blank:', 'blank: [a]', 'blank: [b]'],
  ['home, foo', 'home, food', 'home, foot'],
  ['  - foo', '  - food', '  - foot'],
  ['---\nTodo', 'new: 1\n---\nTodo', 'new: 2\n---\nTodo'],
])('a value two people write at once is the later one, whole: %s (lxorb/orden-issues#2733)', (was, one, other) => {
  expect(crossedIn(NOTE, turned([was, one]), turned([was, other]))).toBe(NOTE.replace(was, other))
  expect(crossedIn(NOTE, turned([was, other], [other, one]), turned([was, other]))).toBe(NOTE.replace(was, other))
})
test('what two people add beside each other, in a list or as other properties, both stay', () => {
  const both = crossedIn(
    NOTE,
    turned(['foo]', 'foo, a]'], ['  - foo\n', '  - foo\n  - a\n'], ['---\nTodo', 'a: 1\n---\nTodo']),
    turned(['foo]', 'foo, b]'], ['  - foo\n', '  - foo\n  - b\n'], ['---\nTodo', 'b: 1\n---\nTodo']),
  )
  for (const one of ['a', 'b']) {
    expect(both).toMatch(new RegExp(`tags: \\[home, foo.*, ${one}`))
    expect(both).toContain(`\n  - ${one}\n`)
    expect(both).toContain(`\n${one}: 1\n`)
  }
  const typed = crossedIn(
    NOTE,
    (text) => text.insert(at(text, 'plan') + 4, ' b'),
    (text) => text.insert(at(text, 'plan'), 'big '),
  )
  expect(typed).toContain('title: A big plan b\n')
})
