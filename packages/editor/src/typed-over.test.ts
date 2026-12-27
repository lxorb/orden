// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { noteState, shown } from '../test/notes'
import { editorState } from './editor'
import { SharedDoc, typedOver } from './shared'

const WORDS = 'one\r\ntwo\rthree\n'
test('words from outside end at the caret, whatever their line ends', () => {
  const state = noteState('a«b»c')
  const { state: after } = state.update(typedOver(state.selection.main, WORDS, 'input', '\r\nd'))
  expect(shown(after)).toBe('aone\ntwo\nthree\n‸\ndc')
})
test('a note opens with the caret at its end, whatever its line ends', () => {
  for (const from of [{ doc: WORDS }, { shared: new SharedDoc(WORDS) }])
    for (const selection of ['end', { anchor: WORDS.length }] as const)
      expect(shown(editorState({ ...from, selection }))).toBe('one\ntwo\nthree\n‸')
})
