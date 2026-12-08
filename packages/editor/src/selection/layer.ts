import type { Extension } from '@codemirror/state'
import { drawSelection, EditorView, type LayerMarker, layer, RectangleMarker } from '@codemirror/view'
import { type SelectionArea, selectionArea, type SelectionRect } from './shape'

class Shape implements LayerMarker {
  constructor(private readonly area: SelectionArea) {}
  eq(other: LayerMarker): boolean {
    if (!(other instanceof Shape)) return false
    const { left, top, width, height, path } = other.area
    return (
      left === this.area.left &&
      top === this.area.top &&
      width === this.area.width &&
      height === this.area.height &&
      path === this.area.path
    )
  }
  draw(): HTMLElement {
    const dom = document.createElement('div')
    dom.className = 'cm-orden-selection-block'
    this.place(dom)
    return dom
  }
  update(dom: HTMLElement): boolean {
    this.place(dom)
    return true
  }
  private place(dom: HTMLElement): void {
    const { left, top, width, height, path } = this.area
    dom.style.left = `${left}px`
    dom.style.top = `${top}px`
    dom.style.width = `${width}px`
    dom.style.height = `${height}px`
    dom.style.clipPath = `path('${path}')`
  }
}
const shapes = layer({
  above: false,
  class: 'cm-orden-selection',
  update: (update) => update.docChanged || update.selectionSet || update.viewportChanged,
  markers: (view) => {
    const rects: SelectionRect[] = []
    for (const range of view.state.selection.ranges) {
      if (range.empty) continue
      for (const { left, top, width, height } of RectangleMarker.forRange(view, '', range))
        if (width !== null) rects.push({ left, top, width, height })
    }
    if (!rects.length) return []
    const { left, top } = view.scrollDOM.getBoundingClientRect()
    const area = selectionArea(rects, { left, top, ratio: view.dom.ownerDocument.defaultView?.devicePixelRatio ?? 1 })
    return area ? [new Shape(area)] : []
  },
})
const style = EditorView.baseTheme({
  '.cm-orden-selection-block': {
    position: 'absolute',
    background: 'var(--selection)',
    animation: 'cm-orden-selection-in var(--dur-fast, 130ms) var(--ease-out, ease-out)',
  },
  '@keyframes cm-orden-selection-in': {
    from: { opacity: 0 },
    to: { opacity: 1 },
  },
  '.cm-selectionBackground': { display: 'none' },
})
export const ordenSelection = (): Extension => [drawSelection(), shapes, style]
