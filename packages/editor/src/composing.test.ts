// @vitest-environment jsdom @vitest-environment-options { "userAgent": "Linux Chrome/143.0.0.0" }
import { expect, test } from 'vitest'
import { noteView, shown } from '../test/notes'

const TABLE = '| a | b |\n| --- | --- |\n| 1 | 2 |'
test.each([
  ['over a selection of hidden marks', '#«### vel»vet', '#ㅎ‸vet'],
  ['right under a table', `${TABLE}\n‸\nend`, `${TABLE}\n\nㅎ‸\nend`],
  ['over a line above a table', `«amber»\n\n${TABLE}`, `ㅎ‸\n\n${TABLE}`],
  ['over the end of a line and all of the next', 'one am«ber\ntwo» three', 'one amㅎ‸ three'],
  ['over a first line of dashes, which is left empty', '«---»\n---', 'ㅎ‸\n---'],
])('an input method keeps the piece of text it writes in: %s', async (_, before, after) => {
  const view = noteView(before)
  view.focus()
  const compose = (type: string) => view.contentDOM.dispatchEvent(new CompositionEvent(type, { bubbles: true }))
  compose('compositionstart')
  const page = view.contentDOM.innerHTML
  const picked = document.getSelection()!
  const { startContainer: node, startOffset: offset } = picked.getRangeAt(0)
  view.contentDOM.dispatchEvent(
    new InputEvent('beforeinput', { inputType: 'insertCompositionText', data: 'ㅎ', bubbles: true }),
  )
  expect(view.contentDOM.innerHTML).toBe(page)
  expect(picked).toMatchObject({ isCollapsed: true, focusNode: node, focusOffset: offset })
  const written = node instanceof Text ? node : node.insertBefore(new Text(), node.childNodes[offset] ?? null)
  const at = node instanceof Text ? offset : 0
  written.insertData(at, 'ㅎ')
  picked.collapse(written, at + 1)
  await new Promise((done) => setTimeout(done, 20))
  expect(shown(view.state)).toBe(after)
  expect(view.contentDOM.contains(written)).toBe(true)
})
test('an input method that writes nothing between two marks leaves every mark drawn', async () => {
  const view = noteView('$x$\n**eagle*‸*')
  view.focus()
  view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  const { node } = view.domAtPos(12)
  const marks = node as Text
  for (const data of ['*か*', '**']) {
    marks.data = data
    document.getSelection()!.collapse(marks, data.length - 1)
    await new Promise((done) => setTimeout(done, 20))
  }
  expect(view.contentDOM.lastElementChild!.textContent).toBe('**eagle**')
})
