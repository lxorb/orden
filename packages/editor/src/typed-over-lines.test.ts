// @vitest-environment jsdom @vitest-environment-options { "userAgent": "Linux Chrome/143.0.0.0" }
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { EditorView } from '@codemirror/view'
import { noteView, shown } from '../test/notes'

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => void vi.useRealTimers())
const typed = (view: EditorView, data: string) =>
  view.contentDOM.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true }))
const flushed = () => new Promise((done) => setTimeout(done, 20))
test('a letter typed over a selection of lines that ends before hidden marks leaves the caret behind it', async () => {
  const view = noteView('one «two\n\nthree» **four** five')
  view.focus()
  const [first, , last] = view.contentDOM.querySelectorAll('.cm-line')
  typed(view, 'z')
  const joined = new Text('one zfour five')
  first!.replaceChildren(joined)
  last!.previousElementSibling!.remove()
  last!.remove()
  document.getSelection()!.collapse(joined, 7)
  await flushed()
  expect(shown(view.state)).toBe('one z‸ **four** five')
})
test('a letter typed over a word and a picture takes both, however late the page is read', async () => {
  const view = noteView('o«ne ![s](1.png)» fern')
  view.focus()
  typed(view, 'z')
  vi.advanceTimersByTime(200)
  const words = document.createTreeWalker(view.contentDOM, NodeFilter.SHOW_TEXT).nextNode() as Text
  words.data = 'oz'
  document.getSelection()!.collapse(words, 2)
  await flushed()
  expect(shown(view.state)).toBe('oz‸ fern')
})
test('a selection that grows right after a letter was typed is not typed over', async () => {
  const view = noteView('one «\n\nfour» **five**\nsix')
  view.focus()
  typed(view, 'z')
  const lines = view.contentDOM.querySelectorAll('.cm-line')
  document.getSelection()!.setBaseAndExtent(lines[0]!, 0, lines[3]!, 1)
  document.dispatchEvent(new Event('selectionchange'))
  await flushed()
  expect(view.state.doc.toString()).toBe('one \n\nfour **five**\nsix')
})
