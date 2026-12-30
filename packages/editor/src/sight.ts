import type { Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { caretRect } from './table/caret'

type SeenAt = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
interface Drawn {
  docView: { coordsAt: (at: number, side: number) => SeenAt | null }
}
export type OnSight = (at: SeenAt, again: () => void) => void
const HOLDS = new Set(['Shift', 'Control', 'Alt', 'Meta'])
export const heldByAWidget = ({ root, contentDOM }: EditorView): boolean =>
  root.activeElement !== contentDOM && contentDOM.contains(root.activeElement)
const show = (view: EditorView, at: Parameters<typeof EditorView.scrollIntoView>[0]) =>
  view.dispatch({ effects: EditorView.scrollIntoView(at) })
export const sight = (onSight: OnSight): Extension => [
  EditorView.scrollHandler.of((view, range) => {
    const { docView } = view as unknown as Drawn
    const { state } = view
    const inner = heldByAWidget(view) ? view.root.activeElement : null
    const at = inner
      ? (caretRect() ?? inner.getBoundingClientRect())
      : docView.coordsAt(range.head, range.assoc || (range.head > range.anchor ? -1 : 1))
    const again = () => {
      if (view.state === state) show(view, range)
    }
    if (at) onSight(at, again)
    return true
  }),
  ViewPlugin.define((view) => {
    const { contentDOM } = view
    const written = (event: Event) => {
      if (!heldByAWidget(view) || (event instanceof KeyboardEvent && HOLDS.has(event.key))) return
      show(view, view.posAtDOM(event.target as Node))
    }
    contentDOM.addEventListener('keydown', written, true)
    contentDOM.addEventListener('input', written, true)
    return {
      destroy: () => {
        contentDOM.removeEventListener('keydown', written, true)
        contentDOM.removeEventListener('input', written, true)
      },
    }
  }),
]
