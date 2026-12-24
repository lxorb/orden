// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { createEditor } from './editor'
import { placeAt } from './scroll'

test('the first line is the top of the note, room over the title and all', () => {
  expect(placeAt(0)).toBeNull()
})
test('any other line is put against the top', () => {
  expect(placeAt(42)).not.toBeNull()
})
test('a press beside the text leaves the keyboard in the text', () => {
  const view = createEditor({ parent: document.body, doc: 'words' })
  view.focus()
  view.scrollDOM.focus()
  document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  expect(document.activeElement).toBe(view.contentDOM)
  view.destroy()
})
