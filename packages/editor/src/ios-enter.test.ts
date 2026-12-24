// @vitest-environment jsdom @vitest-environment-options { "userAgent": "iPhone; CPU iPhone OS 18_7 like Mac OS X AppleWebKit/605.1.15 Mobile/15E148" }
import { expect, test } from 'vitest'
import { noteView } from '../test/notes'

const enter = (type: string) => new KeyboardEvent(type, { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true })
const pass = () => new Promise((done) => setTimeout(done, 100))
test.each([
  ['its line break comes late', '\n\n'],
  ['its line break never comes', ''],
])('an Enter on an iPhone makes one new line when %s', async (_, drawn) => {
  const view = noteView('row‸')
  view.contentDOM.dispatchEvent(enter('keydown'))
  await pass()
  const words = document.createTreeWalker(view.contentDOM, NodeFilter.SHOW_TEXT).nextNode() as Text
  if (drawn) {
    words.data += drawn
    getSelection()?.collapse(words, words.length - 1)
  }
  await pass()
  view.contentDOM.dispatchEvent(enter('keyup'))
  await pass()
  expect(view.state.doc.toString()).toBe('row\n')
})
