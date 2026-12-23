// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { expect, test, vi } from 'vitest'
import '@orden/markdown/eager'
import { tableCell } from '../../test/cells'
import { SharedDoc } from '../shared'
import { selectIn } from './caret'
import { tableMenuAt } from './widget'

function pastedInCell() {
  let stored: (path: string) => void = () => undefined
  const cell = tableCell('one two', { onImage: () => new Promise((resolve) => (stored = resolve)) })
  const view = EditorView.findFromDOM(cell.closest<HTMLElement>('.cm-editor')!)!
  const note = new SharedDoc(view.state.doc)
  note.join(view)
  cell.tabIndex = 0
  cell.focus()
  selectIn(cell, 4)
  const event = new Event('paste', { bubbles: true, cancelable: true })
  const files = [new File([new Uint8Array([1])], 'a.png', { type: 'image/png' })]
  Object.defineProperty(event, 'clipboardData', { value: { files, getData: () => '' } })
  cell.dispatchEvent(event)
  const landed = () => vi.waitFor(() => expect(note.text.toString()).toContain('![](a.png)'))
  return {
    view,
    cell,
    note,
    landed,
    store: () => stored('a.png'),
    words: () => note.text.toString().replace(/ +/g, ' '),
  }
}
test.each([
  ['Insert row below', '| one ![](a.png)two | plain |'],
  ['Insert column left', '| | one ![](a.png)two | plain |'],
  ['Delete column', '| plain |\n\n![](a.png)\n'],
])('a picture pasted in a cell lands after %s, under the table if its cell is gone', async (label, wanted) => {
  const { cell, store, landed, words } = pastedInCell()
  tableMenuAt(cell)
    ?.entries.find((one) => one?.label === label)
    ?.run()
  store()
  await landed()
  expect(words()).toContain(wanted)
})
test('it leaves the focus and the caret to a person who went on in the note', async () => {
  const { view, store, landed } = pastedInCell()
  view.contentDOM.focus()
  view.dispatch({ selection: { anchor: 2 } })
  store()
  await landed()
  expect(document.activeElement === view.contentDOM).toBe(true)
  expect(view.state.selection.main.head).toBe(2)
})
test('it waits for the word being composed', async () => {
  const { cell, note, store, landed, words } = pastedInCell()
  cell.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  cell.textContent = 'one 字two'
  store()
  await vi.waitFor(() => Promise.resolve())
  expect(note.text.toString()).not.toContain('a.png')
  cell.dispatchEvent(new CompositionEvent('compositionend', { data: '字', bubbles: true }))
  await landed()
  expect(words()).toContain('| one ![](a.png)字two | plain |')
})
