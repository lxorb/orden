// @vitest-environment jsdom @vitest-environment-options { "userAgent": "Linux Chrome/143.0.0.0" }
import { expect, test } from 'vitest'
import { noteView, shown } from '../test/notes'

test('a letter typed over a selection of lines that ends before hidden marks leaves the caret behind it', async () => {
  const view = noteView('one «two\n\nthree» **four** five')
  view.focus()
  const [first, , last] = view.contentDOM.querySelectorAll('.cm-line')
  view.contentDOM.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'z', bubbles: true }))
  const typed = document.createTextNode('one zfour five')
  first!.replaceChildren(typed)
  last!.previousElementSibling!.remove()
  last!.remove()
  document.getSelection()!.collapse(typed, 7)
  await new Promise((done) => setTimeout(done, 20))
  expect(shown(view.state)).toBe('one z‸ **four** five')
})
