// @vitest-environment jsdom
import { selectLine } from '@codemirror/commands'
import { EditorSelection } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import '@orden/markdown/eager'
import { describe, expect, test } from 'vitest'
import { noteView, press } from '../test/notes'
import { copiedFlavours } from './copy'
import { setModes } from './modes'

interface Item {
  view: EditorView
  from: number
  words: number
  to: number
}
const picks = (view: EditorView, anchor: number, head = anchor, userEvent = 'select.pointer') =>
  view.dispatch({ selection: EditorSelection.range(anchor, head), userEvent })
const picked = ({ view }: Item) => [view.state.selection.main.anchor, view.state.selection.main.head]
const head = ({ view }: Item) => view.state.selection.main.head
const until = (item: Item, done: () => boolean, key: string, held: KeyboardEventInit = {}) => {
  for (let step = 0; step < 40 && !done(); step++) press(item.view, key, held)
}
const WAYS: [string, (item: Item) => void][] = [
  [
    'a drag back over the line',
    (item) => {
      for (let at = item.to; at >= item.from; at--) picks(item.view, item.to, at)
    },
  ],
  ['Shift+Left', (item) => until(item, () => head(item) < item.words, 'ArrowLeft', { shiftKey: true })],
  [
    'Ctrl+Shift+Left',
    (item) => until(item, () => head(item) < item.words, 'ArrowLeft', { shiftKey: true, ctrlKey: true }),
  ],
  ['Shift+Home twice', (item) => until(item, () => head(item) < item.words, 'Home', { shiftKey: true })],
  [
    'a triple click',
    (item) => {
      picks(item.view, item.words)
      picks(item.view, item.from, item.to + 1)
    },
  ],
  ['select line', (item) => void selectLine(item.view)],
]
describe.each([
  ['- [ ] milk', 'milk', false],
  ['- [x] milk', 'milk', false],
  ['- milk', 'milk', false],
  ['1. [ ] milk', 'milk', false],
  ['  - [ ] milk', 'milk', false],
  ['> - [x] milk', 'milk', true],
  ['## Plan', 'Plan', true],
  ['> quoted words', 'quoted words', true],
  ['> [!note] Title', '[!note] Title', true],
])('the hidden marker of %j', (line, words, quiet) => {
  const from = 'intro\n'.length
  const start = from + line.indexOf(words)
  const hidden = Array.from({ length: start - from }, (_, at) => from + at)
  const item = (): Item => {
    const view = noteView(`intro\n${line}‸\nend`)
    if (quiet) setModes(view, { quietMarks: true })
    return { view, from, words: start, to: from + line.length }
  }
  test.each(WAYS)('is taken with the words by %s, and the line stays', (_name, select) => {
    for (const key of ['Backspace', 'Delete']) {
      const one = item()
      select(one)
      expect([...picked(one)].sort((a, b) => a - b)).toEqual([one.from, one.to])
      expect(copiedFlavours(one.view.state)?.text).toBe(line)
      press(one.view, key)
      expect(one.view.state.doc.toString()).toBe('intro\n\nend')
      expect(head(one)).toBe(from)
    }
  })
  test('goes on to the next line with select line pressed again', () => {
    const one = item()
    selectLine(one.view)
    selectLine(one.view)
    expect(picked(one)).toEqual([one.from, one.to + 1])
  })
  test('never holds the end of a selection', () => {
    for (const at of hidden) {
      const one = item()
      picks(one.view, one.to, at)
      expect(picked(one)).toEqual([one.to, one.from])
      if (at === from) continue
      picks(one.view, 1)
      picks(one.view, 1, at)
      expect(picked(one)).toEqual([1, one.words])
    }
  })
  test('is stepped over whole by Shift and an arrow', () => {
    const one = item()
    picks(one.view, one.to, one.from)
    press(one.view, 'ArrowRight', { shiftKey: true })
    expect(picked(one)).toEqual([one.to, one.words])
    picks(one.view, one.from - 1, undefined, 'select')
    until(one, () => head(one) >= one.words, 'ArrowRight', { shiftKey: true })
    expect(picked(one)).toEqual([one.from - 1, one.words])
  })
  test('stays when only the words are picked', () => {
    const one = item()
    press(one.view, 'Home', { shiftKey: true })
    expect(picked(one)).toEqual([one.to, one.words])
    press(one.view, 'Backspace')
    expect(one.view.state.doc.toString()).toBe(`intro\n${line.slice(0, line.indexOf(words))}\nend`)
  })
  test.each<[string, (item: Item) => void]>([
    [
      'a click',
      (one) => one.view.dispatch({ selection: EditorSelection.cursor(start, -1), userEvent: 'select.pointer' }),
    ],
    ['Home', (one) => void press(one.view, 'Home')],
    ['Left', (one) => until(one, () => head(one) <= start, 'ArrowLeft')],
    [
      'Right from the line above',
      (one) => {
        picks(one.view, from - 1, undefined, 'select')
        until(one, () => head(one) >= start, 'ArrowRight')
      },
    ],
    ...hidden.map((at): [string, (item: Item) => void] => [
      `a click ${at - from} into it`,
      (one) => picks(one.view, at),
    ]),
  ])('leaves a caret put by %s before the first letter, on screen too', (_name, put) => {
    const one = item()
    one.view.focus()
    put(one)
    expect(head(one)).toBe(start)
    expect(one.view.state.selection.main.assoc).toBeGreaterThanOrEqual(0)
    const { focusNode, focusOffset } = document.getSelection()!
    expect(focusNode?.nodeType).toBe(Node.TEXT_NODE)
    expect(focusNode?.textContent?.slice(focusOffset).charAt(0)).toBe(words.charAt(0))
  })
})
