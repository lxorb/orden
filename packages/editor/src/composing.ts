import { EditorView } from '@codemirror/view'

export const composedAtACaret = EditorView.domEventObservers({
  beforeinput(event, view) {
    if (event.inputType !== 'insertCompositionText' || view.composing || view.state.readOnly) return
    const picked = document.getSelection()
    if (!view.state.selection.main.empty && picked?.rangeCount) picked.collapseToStart()
  },
})
