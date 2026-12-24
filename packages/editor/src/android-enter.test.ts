// @vitest-environment jsdom @vitest-environment-options { "userAgent": "Linux; Android 14 Chrome/143.0.0.0 Mobile" }
import { StateEffect, type TransactionSpec } from '@codemirror/state'
import { expect, test } from 'vitest'
import { noteView } from '../test/notes'

const nothing: TransactionSpec = { effects: StateEffect.define().of(null) }
const change: TransactionSpec = { changes: { from: 0, insert: 'a ' } }
const frame = () => new Promise((done) => requestAnimationFrame(done))
test.each([
  ['drawn by the browser, then an update that changes nothing', '\n\n', [nothing], 'row\n'],
  ['drawn by the browser, then an update that changes the note', '\n\n', [change], 'a row\n'],
  ['drawn by the browser, then both updates', '\n\n', [nothing, change], 'a row\n'],
  ['drawn by the browser, then the end of a composition', '\n\n', ['compositionend'], 'row\n'],
  ['not drawn, then an update that changes nothing', '', [nothing], 'row\n'],
  ['not drawn, then an update that changes the note', '', [change], 'a row\n'],
])('an Enter waiting on Android makes one new line: %s', async (_, drawn, updates, wanted) => {
  const view = noteView('row‸')
  view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, cancelable: true }))
  expect(view.state.doc.toString()).toBe('row')
  const words = document.createTreeWalker(view.contentDOM, NodeFilter.SHOW_TEXT).nextNode() as Text
  if (drawn) {
    words.data += drawn
    getSelection()?.collapse(words, words.length - 1)
  }
  for (const one of updates) {
    if (typeof one === 'string') view.contentDOM.dispatchEvent(new Event(one, { bubbles: true }))
    else view.dispatch(one)
  }
  await frame()
  await frame()
  expect(view.state.doc.toString()).toBe(wanted)
})
