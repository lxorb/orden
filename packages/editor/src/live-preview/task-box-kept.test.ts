// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { afterEach, expect, test, vi } from 'vitest'
import '@orden/markdown/eager'
import { noteView, typed } from '../../test/notes'
import { parsed } from '../../test/parsed'

afterEach(() => void vi.restoreAllMocks())
const NOTE = '# Day\n\nabove\n\n- [ ] buy milk\n- [x] essen (30 min)\n- [x] plain done\n\nbelow\n‸'
const boxes = (view: EditorView) => [...view.contentDOM.querySelectorAll<HTMLInputElement>('input.orden-checkbox')]
function hurry(cost = 50) {
  let clock = Date.now()
  return vi.spyOn(Date, 'now').mockImplementation(() => (clock += cost))
}
const readOn = (view: EditorView) => {
  parsed(view.state)
  view.dispatch({})
}
const tick = (box?: Element) => box?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
function typeAfter(view: EditorView, words: string) {
  for (const letter of 'abc') {
    const at = view.state.doc.toString().indexOf(words) + words.length
    view.dispatch({ changes: { from: at, insert: letter }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
    words += letter
  }
}
test('a task whose first word is deleted shows the space before the next, so what is typed there stays apart', () => {
  const view = noteView('- [ ] «old» words\n')
  typed(view, '')
  expect(view.contentDOM.querySelector('.cm-line')?.textContent).toBe(' words')
  const covered = view.state.facet(EditorView.atomicRanges).map((ranges) => ranges(view))
  const { head } = view.state.selection.main
  for (const ranges of covered) ranges.between(head, head, (from, to) => expect(from < head && head < to).toBe(false))
})
const WORDS = ['above', 'essen', 'essen (30 min)']
test.each([
  ...WORDS.map((words) => [words, '', 0] as const),
  ...WORDS.map((words) => [words, ' on a machine too busy to read the note', 50] as const),
])('typing after %j keeps every box%s, and each still ticks its own line', (words, _, cost) => {
  const view = noteView(NOTE)
  hurry(cost)
  const before = boxes(view)
  expect(before).toHaveLength(3)
  typeAfter(view, words)
  expect(boxes(view).map((box, at) => box === before[at])).toEqual([true, true, true])
  tick(before[0])
  readOn(view)
  tick(before[2])
  readOn(view)
  expect(boxes(view)[2]).toBe(before[2])
  expect(boxes(view).map((box) => box.checked)).toEqual([true, true, false])
  expect(view.state.doc.toString()).toMatch(/- \[x] buy milk\n- \[x] .*\n- \[ ] plain done/)
})
test('on a machine too busy to read the note, a line broken inside a hidden mark is shown as written, and so is a mark beside the caret', () => {
  const doc = 'a\n\n## Two\n\n- [ ] b\n\n> c\n\n$a b$\n\n**d** e\n'
  for (const found of doc.matchAll(/ (?!e)/g)) {
    const view = noteView(doc)
    const mocked = hurry()
    view.dispatch({ changes: { from: found.index, to: found.index + 1, insert: '\n' } })
    const lines = [...view.contentDOM.querySelectorAll('.cm-line')].map((line) => line.textContent)
    expect(lines).toHaveLength(view.state.doc.lines)
    view.dispatch({
      changes: { from: 0, insert: 'x' },
      selection: { anchor: view.state.doc.toString().indexOf('d**') + 1 },
    })
    expect(view.contentDOM.textContent).toContain('**d')
    mocked.mockRestore()
  }
})
test('a machine too busy to read the note shows all of it, while words are typed above, as it does once it is read', () => {
  const view = noteView(
    '# Day\n\nabove\n\n## **Two** `c`\n\n- a [[Note]]\n  - *b* $x$\n\n> c[^1]\n\n1. שלום\n\n[^1]: d\n‸',
  )
  hurry()
  typeAfter(view, 'above')
  const { innerHTML } = view.contentDOM
  readOn(view)
  expect(innerHTML).toBe(view.contentDOM.innerHTML)
})
