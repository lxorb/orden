// @vitest-environment jsdom
import { selectLine } from '@codemirror/commands'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection } from '@codemirror/state'
import { type EditorView, runScopeHandlers } from '@codemirror/view'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import '@orden/markdown/eager'
import { copiedFlavours, readyToCopy } from './copy'
import { createEditor } from './editor'
import { setQuietMarks } from './modes'

const open: EditorView[] = []
beforeAll(async () => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  await readyToCopy()
})
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
interface Case {
  line: string
  words: string
  quiet: boolean
}
const CASES: [string, Case][] = [
  ['an open task', { line: '- [ ] milk', words: 'milk', quiet: false }],
  ['a done task', { line: '- [x] milk', words: 'milk', quiet: false }],
  ['a bullet', { line: '- milk', words: 'milk', quiet: false }],
  ['a numbered task', { line: '1. [ ] milk', words: 'milk', quiet: false }],
  ['an indented task', { line: '  - [ ] milk', words: 'milk', quiet: false }],
  ['a task in a quote', { line: '> - [x] milk', words: 'milk', quiet: true }],
  ['a heading', { line: '## Plan', words: 'Plan', quiet: true }],
  ['a quote', { line: '> quoted words', words: 'quoted words', quiet: true }],
  ['a callout', { line: '> [!note] Title', words: '[!note] Title', quiet: true }],
]
const DOC = (line: string) => `intro\n${line}\nend`
interface Item {
  view: EditorView
  from: number
  words: number
  to: number
}
function itemOf({ line, words, quiet }: Case): Item {
  const view = createEditor({ parent: document.body, doc: DOC(line) })
  open.push(view)
  if (quiet) setQuietMarks(view, true)
  ensureSyntaxTree(view.state, view.state.doc.length, 10_000)
  return { view, ...spans({ line, words, quiet }) }
}
function spans({ line, words }: Case) {
  const from = 'intro\n'.length
  return { from, words: from + line.indexOf(words), to: from + line.length }
}
function press(view: EditorView, key: string, mods: { shiftKey?: boolean; ctrlKey?: boolean } = {}) {
  runScopeHandlers(view, new KeyboardEvent('keydown', { key, ...mods }), 'editor')
}
function picked(view: EditorView): [number, number] {
  const { anchor, head } = view.state.selection.main
  return [anchor, head]
}
function cutText(view: EditorView): string {
  const kept: Record<string, string> = {}
  const event = new Event('cut', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { setData: (type: string, value: string) => (kept[type] = value) },
  })
  view.contentDOM.dispatchEvent(event)
  return kept['text/plain'] ?? ''
}
function caretAtEnd(item: Item, userEvent = 'select') {
  item.view.dispatch({ selection: EditorSelection.cursor(item.to), userEvent })
}
function shiftLeftPastWords(item: Item) {
  caretAtEnd(item)
  for (let step = 0; step < 40 && item.view.state.selection.main.head >= item.words; step++) {
    press(item.view, 'ArrowLeft', { shiftKey: true })
  }
}
const WAYS: [string, (item: Item) => void][] = [
  [
    'a mouse drag from the end of the line to its start',
    (item) => {
      caretAtEnd(item, 'select.pointer')
      for (let at = item.to; at >= item.from; at--) {
        item.view.dispatch({ selection: EditorSelection.range(item.to, at), userEvent: 'select.pointer' })
      }
    },
  ],
  ['Shift+Left past the start of the words', shiftLeftPastWords],
  [
    'Ctrl+Shift+Left past the start of the words',
    (item) => {
      caretAtEnd(item)
      for (let step = 0; step < 10 && item.view.state.selection.main.head >= item.words; step++) {
        press(item.view, 'ArrowLeft', { shiftKey: true, ctrlKey: true })
      }
    },
  ],
  [
    'Shift+Home twice',
    (item) => {
      caretAtEnd(item)
      press(item.view, 'Home', { shiftKey: true })
      press(item.view, 'Home', { shiftKey: true })
    },
  ],
  [
    'a triple click',
    (item) => {
      item.view.dispatch({ selection: EditorSelection.cursor(item.words), userEvent: 'select.pointer' })
      item.view.dispatch({ selection: EditorSelection.range(item.from, item.to + 1), userEvent: 'select.pointer' })
    },
  ],
  [
    'select line',
    (item) => {
      caretAtEnd(item)
      selectLine(item.view)
    },
  ],
]
describe.each(CASES)('selecting the whole of %s', (_, spec) => {
  describe.each(WAYS)('by %s', (_, select) => {
    test('selects the hidden marker with the words, not the line break', () => {
      const item = itemOf(spec)
      select(item)
      const { from, to } = item.view.state.selection.main
      expect([from, to]).toEqual([item.from, item.to])
    })
    test('Backspace empties the line and leaves the caret on it', () => {
      const item = itemOf(spec)
      select(item)
      press(item.view, 'Backspace')
      expect(item.view.state.doc.toString()).toBe('intro\n\nend')
      expect(item.view.state.selection.main.head).toBe(item.from)
    })
    test('Delete empties the line and leaves the caret on it', () => {
      const item = itemOf(spec)
      select(item)
      press(item.view, 'Delete')
      expect(item.view.state.doc.toString()).toBe('intro\n\nend')
      expect(item.view.state.selection.main.head).toBe(item.from)
    })
    test('cut empties the line and puts the Markdown of the item on the clipboard', () => {
      const item = itemOf(spec)
      select(item)
      expect(cutText(item.view)).toBe(spec.line)
      expect(item.view.state.doc.toString()).toBe('intro\n\nend')
    })
    test('copy carries the Markdown of the item without the line break', () => {
      const item = itemOf(spec)
      select(item)
      expect(copiedFlavours(item.view.state)?.text).toBe(spec.line)
    })
  })
  test('select line pressed again goes on to take the next line', () => {
    const item = itemOf(spec)
    caretAtEnd(item)
    selectLine(item.view)
    selectLine(item.view)
    const { from, to } = item.view.state.selection.main
    expect([from, to]).toEqual([item.from, item.to + 1])
  })
})
describe.each(CASES)('a selection end never rests inside the hidden marker of %s', (_, spec) => {
  const inside = (item: Item, pos: number) => pos > item.from && pos < item.words
  test('while a mouse drag moves over the marker one place at a time', () => {
    const item = itemOf(spec)
    caretAtEnd(item, 'select.pointer')
    for (let at = item.to; at >= item.from; at--) {
      item.view.dispatch({ selection: EditorSelection.range(item.to, at), userEvent: 'select.pointer' })
      const [, head] = picked(item.view)
      expect(inside(item, head)).toBe(false)
      expect(head).toBe(at >= item.words ? at : item.from)
    }
  })
  test('when a drag jumps straight from the words to any place in the marker', () => {
    for (let at = spans(spec).from; at < spans(spec).words; at++) {
      const item = itemOf(spec)
      caretAtEnd(item, 'select.pointer')
      item.view.dispatch({ selection: EditorSelection.range(item.to, at), userEvent: 'select.pointer' })
      expect(picked(item.view)).toEqual([item.to, item.from])
    }
  })
  test('when a drag from the line above ends in the marker', () => {
    for (let at = spans(spec).from + 1; at < spans(spec).words; at++) {
      const item = itemOf(spec)
      item.view.dispatch({ selection: EditorSelection.cursor(1), userEvent: 'select.pointer' })
      item.view.dispatch({ selection: EditorSelection.range(1, at), userEvent: 'select.pointer' })
      expect(picked(item.view)).toEqual([1, item.words])
    }
  })
  test('Shift+Right from the start of the line steps back to the words', () => {
    const item = itemOf(spec)
    shiftLeftPastWords(item)
    expect(picked(item.view)).toEqual([item.to, item.from])
    press(item.view, 'ArrowRight', { shiftKey: true })
    expect(picked(item.view)).toEqual([item.to, item.words])
  })
  test('Shift+Right from the line above takes the marker and then the words', () => {
    const item = itemOf(spec)
    item.view.dispatch({ selection: EditorSelection.cursor(item.from - 1), userEvent: 'select' })
    for (let step = 0; step < 10 && item.view.state.selection.main.head < item.words; step++) {
      press(item.view, 'ArrowRight', { shiftKey: true })
      expect(inside(item, item.view.state.selection.main.head)).toBe(false)
    }
    expect(picked(item.view)).toEqual([item.from - 1, item.words])
  })
})
describe.each(CASES)('selections of only the words of %s', (_, spec) => {
  test('a first Shift+Home stops where the words start', () => {
    const item = itemOf(spec)
    caretAtEnd(item)
    press(item.view, 'Home', { shiftKey: true })
    expect(picked(item.view)).toEqual([item.to, item.words])
  })
  test('a drag that ends where the words start keeps the marker', () => {
    const item = itemOf(spec)
    caretAtEnd(item, 'select.pointer')
    item.view.dispatch({ selection: EditorSelection.range(item.to, item.words), userEvent: 'select.pointer' })
    press(item.view, 'Backspace')
    expect(item.view.state.doc.toString()).toBe(DOC(spec.line.slice(0, spec.line.indexOf(spec.words))))
  })
})
describe.each(CASES)('a caret where the words of %s start', (_, spec) => {
  const leansOnWords = (item: Item) => {
    const { head, assoc } = item.view.state.selection.main
    expect(head).toBe(item.words)
    expect(assoc).toBeGreaterThanOrEqual(0)
  }
  test('put there by a click leans on the first letter, not on the marker', () => {
    const item = itemOf(spec)
    item.view.dispatch({ selection: EditorSelection.cursor(item.words, -1), userEvent: 'select.pointer' })
    leansOnWords(item)
  })
  test('put inside the marker by a click lands on the first letter', () => {
    for (let at = spans(spec).from; at < spans(spec).words; at++) {
      const item = itemOf(spec)
      item.view.dispatch({ selection: EditorSelection.cursor(at), userEvent: 'select.pointer' })
      leansOnWords(item)
    }
  })
  test('reached by Home leans on the first letter', () => {
    const item = itemOf(spec)
    caretAtEnd(item)
    press(item.view, 'Home')
    leansOnWords(item)
  })
  test('reached by ArrowLeft leans on the first letter', () => {
    const item = itemOf(spec)
    item.view.dispatch({ selection: EditorSelection.cursor(item.words + 1), userEvent: 'select' })
    press(item.view, 'ArrowLeft')
    leansOnWords(item)
  })
  test('reached by ArrowRight from the line above leans on the first letter', () => {
    const item = itemOf(spec)
    item.view.dispatch({ selection: EditorSelection.cursor(item.from - 1), userEvent: 'select' })
    for (let step = 0; step < 6 && item.view.state.selection.main.head < item.words; step++) {
      press(item.view, 'ArrowRight')
    }
    leansOnWords(item)
  })
  test('is put in the DOM before the first letter, not after the marker', () => {
    const item = itemOf(spec)
    item.view.focus()
    item.view.dispatch({ selection: EditorSelection.cursor(item.words, -1), userEvent: 'select' })
    const at = document.getSelection()
    const node = at?.focusNode
    expect(node?.nodeType).toBe(Node.TEXT_NODE)
    expect(node?.textContent?.slice(at?.focusOffset ?? 0)).toMatch(
      new RegExp(`^${spec.words.charAt(0).replace('[', '\\[')}`),
    )
  })
})
