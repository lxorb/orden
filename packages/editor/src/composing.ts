import { EditorView } from '@codemirror/view'

export const composedAtACaret = EditorView.domEventObservers({
  beforeinput(event, view) {
    const { state } = view
    if (event.inputType !== 'insertCompositionText' || view.composing || state.readOnly) return
    if (state.selection.ranges.some((range) => !range.empty))
      view.dispatch(state.replaceSelection(''), { userEvent: 'input.type' })
  },
})
