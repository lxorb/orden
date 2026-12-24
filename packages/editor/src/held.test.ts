// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { keptViews } from '../test/views'
import { createEditor, editorState } from './editor'
import { HeldState } from './held'
import { documentOf, SharedDoc } from './shared'

const open = keptViews()
const waiting = (note: SharedDoc, caret = 0) =>
  HeldState.waiting(note, editorState({ shared: note, selection: { anchor: caret } }))
const words = ({ state }: Pick<HeldState, 'state'>) => state.doc.toString()
test('a note that waits takes every change made to it and is shown with its caret among them', () => {
  const note = new SharedDoc('one\ntwo\nthree')
  const held = waiting(note, 4)
  note.edit([{ from: 0, to: 0, insert: 'zero\n' }])
  const view = held.show(document.body)
  open.push(view)
  expect([words(view), view.state.selection.main.head]).toEqual(['zero\none\ntwo\nthree', 9])
  expect([documentOf(view), documentOf(held), note.panes]).toEqual([note, null, 1])
})
test('a note that waits passes what is written into it on, and is let go when its tab closes', () => {
  const note = new SharedDoc('hello')
  const held = waiting(note)
  held.dispatch({ changes: { from: 5, insert: '!' } })
  expect([note.text.toString(), note.panes]).toEqual(['hello!', 1])
  held.release()
  expect(note.panes).toBe(0)
})
test('a note put away while somebody composes in it takes the words the room held back, its caret kept (#2176)', () => {
  const note = new SharedDoc('hello')
  const view = createEditor({ parent: document.body, shared: note, selection: { anchor: 3 } })
  open.push(view)
  Object.defineProperty(view, 'composing', { value: true })
  note.arrived([{ from: 5, to: 5, insert: ' world' }])
  expect(note.text.toString()).toBe('hello')
  const held = HeldState.left(note, view)
  expect([note.text.toString(), words(held)]).toEqual(['hello world', 'hello world'])
  expect(held.state.selection.main.head).toBe(3)
})
