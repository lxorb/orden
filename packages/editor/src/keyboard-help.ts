import { EditorView } from '@codemirror/view'
import { rangeWrittenAsIs } from './code'

const NONE = { autocapitalize: 'off', autocorrect: 'off', inputmode: 'text' }
export const keyboardHelp = EditorView.contentAttributes.of(({ state }) =>
  rangeWrittenAsIs(state, state.selection.main)
    ? NONE
    : { autocapitalize: 'sentences', autocorrect: navigator.maxTouchPoints ? 'on' : 'off' },
)
export const noKeyboardHelp = EditorView.contentAttributes.of(NONE)
