import { onceLoaded, pressLoaded } from '@orden/contracts'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { given } from '../given'
import { typedOver } from '../shared'
import { aimAt, later } from '../writing'
import { linkWriter, noteIndex } from './notes'

export const noteCarrier = given<(transfer: DataTransfer | null) => readonly string[]>(() => [])
const noteLinksCode = onceLoaded(() => import('./note-links'))
function over(event: DragEvent, view: EditorView): boolean {
  if (view.state.readOnly || !carried(event, view).length) return false
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  return false
}
export const noteDrops: Extension = EditorView.domEventHandlers({
  dragenter: over,
  dragover: over,
  drop(event, view) {
    const paths = carried(event, view)
    if (view.state.readOnly || !paths.length) return false
    event.preventDefault()
    aimAt(view, event)
    const land = later(view)
    void pressLoaded(noteLinksCode).then(({ noteLinks }) =>
      land((state) =>
        typedOver(
          state.selection.main,
          noteLinks(state.facet(noteIndex), paths, state.facet(linkWriter)),
          'input.drop',
        ),
      ),
    )
    return true
  },
})
const carried = (event: DragEvent, view: EditorView): readonly string[] =>
  view.state.facet(noteCarrier)(event.dataTransfer)
