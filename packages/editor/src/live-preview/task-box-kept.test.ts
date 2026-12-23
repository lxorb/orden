// @vitest-environment jsdom
import type { EditorView } from '@codemirror/view'
import { expect, test } from 'vitest'
import '@orden/markdown/eager'
import { noteView } from '../../test/notes'

const NOTE = '# Day\n\nabove\n\n- [ ] buy milk\n- [x] essen (30 min)\n- [x] plain done\n\nbelow\n‸'
const boxes = (view: EditorView) => [...view.contentDOM.querySelectorAll<HTMLInputElement>('input.orden-checkbox')]
const tick = (box?: Element) => box?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
function typeAfter(view: EditorView, words: string) {
  for (const letter of 'abc') {
    const at = view.state.doc.toString().indexOf(words) + words.length
    view.dispatch({ changes: { from: at, insert: letter }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
    words += letter
  }
}
test.each(['above', 'essen', 'essen (30 min)'])(
  'typing after %j keeps every box, and each still ticks its own line',
  (words) => {
    const view = noteView(NOTE)
    const before = boxes(view)
    expect(before).toHaveLength(3)
    typeAfter(view, words)
    expect(boxes(view).map((box, at) => box === before[at])).toEqual([true, true, true])
    tick(before[0])
    tick(before[2])
    expect(boxes(view)[2]).toBe(before[2])
    expect(boxes(view).map((box) => box.checked)).toEqual([true, true, false])
    expect(view.state.doc.toString()).toMatch(/- \[x] buy milk\n- \[x] .*\n- \[ ] plain done/)
  },
)
