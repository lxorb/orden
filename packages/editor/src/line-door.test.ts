import { EditorSelection, EditorState, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { expect, test } from 'vitest'
import { joinLines, loadLineCommands, sortLines } from './line-door'
import { SharedDoc, sharing } from './shared'

function standIn(doc: string, caret: number) {
  let state = EditorState.create({ doc, selection: EditorSelection.cursor(caret), extensions: sharing() })
  const view = {
    get state() {
      return state
    },
    dispatch: (spec: TransactionSpec) => {
      state = state.update(spec).state
    },
  } as unknown as EditorView
  return { view, text: () => state.doc.toString() }
}
test('a key pressed before the commands land runs as they do, but never in the note shown by then', async () => {
  const stayed = standIn('b\na', 0)
  const moved = standIn('b\na', 0)
  const first = new SharedDoc('b\na')
  first.join(moved.view)
  expect([sortLines(stayed.view), sortLines(moved.view)]).toEqual([true, true])
  expect(stayed.text()).toBe('b\na')
  new SharedDoc('d\nc').join(moved.view)
  await loadLineCommands()
  expect([stayed.text(), moved.text(), first.text.toString()]).toEqual(['a\nb', 'd\nc', 'b\na'])
}, 30_000)
test('once they are here, a press runs in the turn it is made', async () => {
  await loadLineCommands()
  const { view, text } = standIn('one\ntwo', 0)
  view.dispatch({ selection: { anchor: 1 } })
  joinLines(view)
  expect(text()).toBe('one two')
})
