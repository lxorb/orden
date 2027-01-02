// @vitest-environment jsdom
import type { EditorView } from '@codemirror/view'
import { expect, test } from 'vitest'
import { createEditor } from './editor'
import { byAi, type Caret, setAiWrote, SharedDoc, undoEdit } from './shared'
import { later } from './writing'
import { keptViews } from '../test/views'

const NOTE = '# Title\n\nwords'
const open = keptViews()
function shown(at: number): { note: SharedDoc; view: EditorView; heard: Caret[] } {
  const note = new SharedDoc(NOTE)
  const view = createEditor({ parent: document.body, shared: note, selection: { anchor: at } })
  open.push(view)
  const heard: Caret[] = []
  note.caret((caret) => heard.push(caret))
  return { note, view, heard }
}
const at = (head: number, typed: boolean, anchor = head): Caret => ({ anchor, head, typed })
test('typing and its undo tell the place written in, and a caret put somewhere tells that', () => {
  const { view, heard } = shown(7)
  view.dispatch({ changes: { from: 7, insert: 's' }, selection: { anchor: 8 }, userEvent: 'input.type' })
  undoEdit(view)
  view.dispatch({ selection: { anchor: 9, head: 12 }, userEvent: 'select' })
  expect(heard).toEqual([at(8, true), at(7, true), at(12, false, 9)])
})
test('the editor the reader comes back to tells its caret', async () => {
  const { view, heard } = shown(7)
  view.focus()
  await new Promise((done) => setTimeout(done, 40))
  expect(heard).toEqual([at(7, false)])
})
test('words an AI writes for the reader tell the same as words the reader types there (lxorb/orden-issues#3492)', () => {
  const byHand = shown(14)
  const byAgent = shown(3)
  const inNote = shown(3)
  byHand.view.dispatch({ changes: { from: 14, insert: ' more' }, selection: { anchor: 19 }, userEvent: 'input.type' })
  byAgent.note.edit([{ from: 14, to: 14, insert: ' more' }], { userEvent: 'agent' })
  inNote.view.dispatch({ changes: { from: 14, insert: ' more' }, userEvent: byAi('Claude') })
  expect(byHand.heard).toEqual([at(19, true)])
  expect(byAgent.heard).toEqual(byHand.heard)
  expect(inNote.heard).toEqual(byHand.heard)
  expect(byAgent.view.state.selection.main.head).toBe(3)
})
test('words an AI wrote are told with its name wherever they land, and the reader’s own are not (lxorb/orden-issues#3492)', () => {
  const told: [string | null, string][] = []
  setAiWrote((where, ai) => told.push([where(), ai]))
  const { note, view } = shown(7)
  note.where = () => '/Plan.md'
  const rewrite = later(view)
  const insert = { changes: { from: 7, insert: 's' } }
  view.dispatch({ ...insert, userEvent: 'input.paste' })
  view.dispatch({ ...insert, userEvent: byAi('GPT 5.1', 'input.paste') })
  note.leave(view)
  rewrite(() => ({ ...insert, userEvent: byAi('Claude', 'rewrite') }))
  setAiWrote(null)
  expect(told).toEqual([
    ['/Plan.md', 'GPT 5.1'],
    ['/Plan.md', 'Claude'],
  ])
})
test('words from a file or from the room tell nothing, and a listener that stopped hears no more', () => {
  const { note, view, heard } = shown(7)
  note.became('# Other\n\nwords', 'here')
  note.arrived([{ from: 0, to: 0, insert: 'x' }])
  const other: Caret[] = []
  const stop = note.caret((caret) => other.push(caret))
  stop()
  expect(heard).toEqual([])
  view.dispatch({ selection: { anchor: 3 }, userEvent: 'select' })
  expect([heard, other]).toEqual([[at(3, false)], []])
})
