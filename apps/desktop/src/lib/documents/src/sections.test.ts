import { EditorState, SharedDoc } from '@orden/editor'
import { describe, expect, test } from 'vitest'
import { type Heading, scanHeadings } from './api'
import { moveSection, movesSection, sectionSpan } from './sections'

const NOTE = ['# One', 'first', '', '## Under one', 'nested', '', '# Two', 'second', ''].join('\n')
function moved(text: string, from: number, to: number): string | null {
  const headings = scanHeadings(text)
  const made = moveSection(text, headings, from, to)
  if (!made) return null
  let out = text
  for (const change of [...made.changes].sort((a, b) => b.from - a.from)) {
    out = out.slice(0, change.from) + change.insert + out.slice(change.to)
  }
  return out
}
describe('what a section is', () => {
  const headings = scanHeadings(NOTE)
  test('a heading and everything under it, down to the next of its own level', () => {
    const span = sectionSpan(NOTE, headings, 0)
    expect(NOTE.slice(span!.from, span!.to)).toBe('# One\nfirst\n\n## Under one\nnested\n\n')
  })
  test('a deeper heading stops at the next heading of any level at or above it', () => {
    const span = sectionSpan(NOTE, headings, 1)
    expect(NOTE.slice(span!.from, span!.to)).toBe('## Under one\nnested\n\n')
  })
  test('and the last one runs to the end of the note', () => {
    const span = sectionSpan(NOTE, headings, 2)
    expect(NOTE.slice(span!.from, span!.to)).toBe('# Two\nsecond\n')
  })
})
describe('which moves are moves at all', () => {
  const headings = scanHeadings(NOTE)
  test('a section onto another one', () => {
    expect(movesSection(headings, 0, 2)).toBe(true)
    expect(movesSection(headings, 2, 0)).toBe(true)
  })
  test('but never onto itself, or into itself', () => {
    expect(movesSection(headings, 0, 0)).toBe(false)
    expect(movesSection(headings, 0, 1)).toBe(false)
  })
  test('and a row nobody has is nothing to move', () => {
    expect(movesSection(headings, 0, 9)).toBe(false)
    expect(moveSection(NOTE, headings, 0, 9)).toBe(null)
  })
})
describe('moving one', () => {
  test('down the list puts it after the section it was dropped on', () => {
    expect(moved(NOTE, 0, 2)).toBe('# Two\nsecond\n\n# One\nfirst\n\n## Under one\nnested\n')
  })
  test('up the list puts it in front of the section it was dropped on', () => {
    expect(moved(NOTE, 2, 0)).toBe('# Two\nsecond\n\n# One\nfirst\n\n## Under one\nnested\n')
  })
  test('takes the whole of it, children and all', () => {
    const out = moved(NOTE, 0, 2) ?? ''
    expect(out).toContain('## Under one')
    expect(out.match(/## Under one/g)).toHaveLength(1)
    expect(scanHeadings(out).map((one) => one.text)).toEqual(['Two', 'One', 'Under one'])
  })
  test('a nested section on its own, leaving its parent where it was', () => {
    const out = moved(NOTE, 1, 2) ?? ''
    expect(scanHeadings(out).map((one) => one.text)).toEqual(['One', 'Two', 'Under one'])
  })
  test('and leaves the blank lines and the end of the note where they were, whichever way it went', () => {
    const note = '# One\nfirst\n\n# Two\nsecond'
    expect(moved(note, 1, 0)).toBe('# Two\nsecond\n\n# One\nfirst')
    expect(moved(note, 0, 1)).toBe('# Two\nsecond\n\n# One\nfirst')
  })
  test('so an underlined heading is not taken into the words it lands behind', () => {
    const out = moved('One\n===\nfirst\n\n# Two\nsecond', 0, 1) ?? ''
    expect(scanHeadings(out).map((one) => one.text)).toEqual(['Two', 'One'])
  })
  test('as two edits, so nothing outside them is rewritten', () => {
    const headings = scanHeadings(NOTE)
    const made = moveSection(NOTE, headings, 0, 2)
    expect(made?.changes).toHaveLength(2)
    expect(made?.changes.filter((one) => one.insert === '')).toHaveLength(1)
    expect(made?.changes.filter((one) => one.from === one.to)).toHaveLength(1)
  })
})
describe('the caret', () => {
  test('travels with the section it was in', () => {
    const headings = scanHeadings(NOTE)
    const made = moveSection(NOTE, headings, 0, 2, 6)
    const out = moved(NOTE, 0, 2) ?? ''
    expect(out.slice(made!.caret, made!.caret + 5)).toBe('first')
  })
  test('and stays on its own words when it was in a section the move went past', () => {
    const headings = scanHeadings(NOTE)
    const caret = NOTE.indexOf('second')
    const made = moveSection(NOTE, headings, 0, 2, caret)
    const out = moved(NOTE, 0, 2) ?? ''
    expect(out.slice(made!.caret, made!.caret + 6)).toBe('second')
  })
  test('and stays on its own words when the section landed before it', () => {
    const headings = scanHeadings(NOTE)
    const caret = NOTE.indexOf('first')
    const made = moveSection(NOTE, headings, 2, 0, caret)
    const out = moved(NOTE, 2, 0) ?? ''
    expect(out.slice(made!.caret, made!.caret + 5)).toBe('first')
  })
})
const KINDS = ['# line ', '## line ', 'line ', '']
function* notes(): Generator<string> {
  for (let length = 2; length <= 5; length++) {
    for (let nth = 0; nth < KINDS.length ** length; nth++) {
      yield Array.from({ length }, (_, at) =>
        (KINDS[Math.floor(nth / KINDS.length ** at) % KINDS.length] ?? '').replace('line', `line${String(at)}`),
      ).join('\n')
    }
  }
}
function namesAfter(headings: readonly Heading[], from: number, to: number): string[] {
  const past = (at: number) => {
    const next = headings.findIndex((one, index) => index > at && one.level <= headings[at]!.level)
    return next === -1 ? headings.length : next
  }
  const names = headings.map((one) => one.text)
  const moving = names.splice(from, past(from) - from)
  names.splice(to < from ? to : past(to) - moving.length, 0, ...moving)
  return names
}
test('every move in every short note keeps lines whole, headings headings and carets on their words, and is one undo', () => {
  let moves = 0
  for (const text of notes()) {
    const headings = scanHeadings(text)
    const lines = text.split('\n')
    const starts = lines.map((_, at) => lines.slice(0, at).join('\n').length + Math.min(at, 1))
    const written = lines.flatMap((line, at) => (line ? [at] : []))
    for (const from of headings.keys()) {
      for (const to of headings.keys()) {
        const made = moveSection(text, headings, from, to)
        if (!made) continue
        moves++
        const note = new SharedDoc(text)
        const view = { state: EditorState.create({ doc: text }), dispatch: () => undefined }
        note.join(view)
        const update = view.state.update({ changes: made.changes })
        view.state = update.state
        note.local(update.changes, update.state.selection, view)
        const out = note.text.toString()
        const carets = written.map((at) => moveSection(text, headings, from, to, starts[at])!.caret)
        note.undo(view)
        expect({
          text,
          from,
          to,
          lines: out.split('\n').sort(),
          headings: scanHeadings(out).map((one) => one.text),
          atCarets: carets.map((caret) => out.slice(caret).split('\n')[0]),
          undone: note.text.toString(),
          undoneAgain: note.undo(view),
        }).toEqual({
          text,
          from,
          to,
          lines: [...lines].sort(),
          headings: namesAfter(headings, from, to),
          atCarets: written.map((at) => lines[at]),
          undone: text,
          undoneAgain: false,
        })
      }
    }
  }
  expect(moves).toBeGreaterThan(1000)
})
test('a section drag keeps code whole the fences of a block holding a shorter one move with it', () => {
  expect(moved('# A\n````md\n```js\n# not\n```\n````\n# B\nb\n', 1, 0)).toBe(
    '# B\nb\n# A\n````md\n```js\n# not\n```\n````\n',
  )
})
