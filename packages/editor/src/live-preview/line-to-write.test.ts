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
  const view = noteView(before)
  view.contentDOM.dispatchEvent(press())
  expect(shown(view.state)).toBe(after)
})
