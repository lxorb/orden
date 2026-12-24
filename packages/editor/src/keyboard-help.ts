import { EditorView } from '@codemirror/view'
import { rangeWrittenAsIs } from './code'
import { isRead } from './nodes'

const NONE = { autocapitalize: 'off', autocorrect: 'off', inputmode: 'text' }
const given = new WeakMap<EditorView, Record<string, string>>()
export const keyboardHelp = EditorView.contentAttributes.of((view) => {
  const { state } = view
  const { main } = state.selection
  if (!isRead(state, main.to)) return given.get(view) ?? NONE
  const help = rangeWrittenAsIs(state, main)
    ? NONE
    : { autocapitalize: 'sentences', autocorrect: navigator.maxTouchPoints ? 'on' : 'off' }
  given.set(view, help)
  return help
})
export const noKeyboardHelp = EditorView.contentAttributes.of(NONE)
