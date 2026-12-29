import { expect, test } from 'vitest'
import { EditorState } from '@orden/editor'
import { NoteDoc } from './api'

function shown(text: string) {
  const note = new NoteDoc({ kind: 'note', path: '/space/a.md', name: 'a.md', text, dirty: false }, () => undefined)
  const pane = {
    state: EditorState.create({ doc: text }),
    dispatch(spec: Parameters<EditorState['update']>[0]) {
      pane.state = pane.state.update(spec).state
    },
  }
  note.live!.join(pane)
  return { note, pane }
}
test('a note read again from disk is not a step to go back to', () => {
  const { note, pane } = shown('# A\n')
  note.replace('# A, changed by another program\n', false)
  expect([note.live?.undo(pane), note.text, note.dirty]).toEqual([false, '# A, changed by another program\n', false])
})
test('a version put back is a step to go back to, because somebody asked for it', () => {
  const { note, pane } = shown('# A, as it is now\n')
  note.replace('# A, as it was\n')
  expect([note.dirty, note.live?.undo(pane), note.text]).toEqual([true, true, '# A, as it is now\n'])
})
test('words of another device are nobody’s undo here', () => {
  const { note, pane } = shown('# B\n')
  note.live!.arrived([{ from: 3, to: 3, insert: ' from the phone' }])
  expect([note.live?.undo(pane), note.text]).toEqual([false, '# B from the phone\n'])
})
