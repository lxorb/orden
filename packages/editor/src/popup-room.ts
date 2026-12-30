import { EditorView, getTooltip, showTooltip, tooltips } from '@codemirror/view'

function inSight(view: EditorView) {
  const { documentElement } = view.dom.ownerDocument
  const style = getComputedStyle(documentElement)
  const taken = (name: string) => parseFloat(style.getPropertyValue(name)) || 0
  const covered = view.state
    .facet(EditorView.scrollMargins)
    .reduce((most, margins) => Math.max(most, margins(view)?.bottom ?? 0), 0)
  const low = innerHeight - Math.max(taken('--inset-bottom'), taken('--keyboard'))
  return {
    top: taken('--inset-top'),
    left: taken('--inset-left'),
    right: documentElement.clientWidth - taken('--inset-right'),
    bottom: covered ? Math.min(low, view.scrollDOM.getBoundingClientRect().bottom - covered) : low,
  }
}
const GAP = 4
const clearOfField = EditorView.updateListener.of(({ view }) => {
  const field = view.dom.closest('.orden-field')
  if (!field) return
  for (const tooltip of view.state.facet(showTooltip)) {
    const shown = tooltip && getTooltip(view, tooltip)
    if (!shown) continue
    shown.getCoords = (pos) => {
      const box = field.getBoundingClientRect()
      const { left, right } = view.coordsAtPos(pos) ?? box
      return { left, right, top: box.top - GAP, bottom: box.bottom + GAP }
    }
  }
})
export const popupRoom = [tooltips({ position: 'fixed', tooltipSpace: inSight }), clearOfField]
