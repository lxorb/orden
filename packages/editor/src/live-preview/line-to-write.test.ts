// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { noteView, shown } from '../../test/notes'

const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |'
const letter = () => new KeyboardEvent('keypress', { key: 'h', bubbles: true })
const inputMethod = () => new KeyboardEvent('keydown', { key: 'Process', keyCode: 229, bubbles: true })
test.each([
  ['a letter at a table that opens the note', letter, `‸${TABLE}`, `‸\n${TABLE}`],
  ['a letter at a formula that opens the note', letter, '‸$$\nx\n$$', '‸\n$$\nx\n$$'],
  ['an input method at a table that opens the note', inputMethod, `‸${TABLE}`, `‸\n${TABLE}`],
  ['a letter at the end of a table that ends the note', letter, `${TABLE}‸`, `${TABLE}\n\n‸`],
])('%s finds a line to write on', (_, press, before, after) => {
  const view = noteView(before.replace('‸', ''), { selection: { anchor: before.indexOf('‸') } })
  view.contentDOM.dispatchEvent(press())
  expect(shown(view.state)).toBe(after)
})
test('an input method over a selection that starts at a table finds a line inside the selection', () => {
  const view = noteView(`one\n\n«${TABLE}\n\nt»wo`)
  view.contentDOM.dispatchEvent(inputMethod())
  expect(shown(view.state)).toBe(`one\n\n«\n${TABLE}\n\nt»wo`)
})
test('a letter typed after a press beside a table is written at the caret of the note', () => {
  const view = noteView(`on‸e\n\n${TABLE}`)
  view.focus()
  const picked = document.getSelection()!
  picked.collapse(view.contentDOM.querySelector('table')!.parentElement, 0)
  document.dispatchEvent(new Event('selectionchange'))
  view.contentDOM.dispatchEvent(letter())
  expect(view.posAtDOM(picked.focusNode!, picked.focusOffset)).toBe(2)
})
