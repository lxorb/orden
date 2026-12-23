// @vitest-environment jsdom
import type { EditorView } from '@codemirror/view'
import { expect, test } from 'vitest'
import { noteView, typed } from '../test/notes'
import { createEditor, editorState } from './editor'
import { HeldState } from './held'
import { setReadOnlyMode } from './modes'
import { SharedDoc } from './shared'

const NOTE = 'words a guest may only read'
const made = (note: SharedDoc, readOnly: boolean) => createEditor({ parent: document.body, shared: note, readOnly })
const waiting = (note: SharedDoc) => {
  const view = noteView('')
  HeldState.waiting(note, editorState({ shared: note, readOnly: true })).give(view)
  return view
}
const freed = (note: SharedDoc) => {
  const view = made(note, true)
  setReadOnlyMode(view, false)
  return view
}
test.each<[string, (note: SharedDoc) => EditorView, boolean]>([
  ['made read-only', (note) => made(note, true), false],
  ['given a state that is read-only', waiting, false],
  ['made read-only and then freed', freed, true],
  ['made to be written in', (note) => made(note, false), true],
])('an editor %s shows what others write, and takes typing only where it may be written in', (_, build, writes) => {
  const note = new SharedDoc(NOTE)
  const view = build(note)
  typed(view, 'x')
  const wanted = writes ? `x${NOTE}` : NOTE
  expect([view.state.doc.toString(), note.text.toString()]).toEqual([wanted, wanted])
  note.arrived([{ from: 0, to: 0, insert: 'more ' }])
  expect(view.state.doc.toString()).toBe(`more ${wanted}`)
  view.destroy()
})
