import { EditorView } from '@codemirror/view'

export const composedAtACaret = EditorView.domEventObservers({
  beforeinput(event, view) {
    const { state } = view
    if (event.inputType !== 'insertCompositionText' || view.composing || state.readOnly) return
    if (state.selection.ranges.every((range) => range.empty)) return
    view.dispatch(state.replaceSelection(''), { userEvent: 'input.type' })
    const { node, offset } = view.domAtPos(view.state.selection.main.head)
    document.getSelection()?.collapse(node, offset)
  },
})
