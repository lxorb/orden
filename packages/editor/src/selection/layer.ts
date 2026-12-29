import type { Extension } from '@codemirror/state'
import {
  drawSelection,
  EditorView,
  type LayerMarker,
  layer,
  RectangleMarker,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view'
import { element } from '../element'
import { type SelectionArea, selectionArea, type SelectionRect } from './shape'

class Shape implements LayerMarker {
  constructor(private readonly area: SelectionArea) {}
  eq(other: LayerMarker): boolean {
    if (!(other instanceof Shape)) return false
    return JSON.stringify(other.area) === JSON.stringify(this.area)
  }
  draw(): HTMLElement {
    const dom = element('div', 'cm-orden-selection-block')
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
const BLINK = 600
type Clock = (run: () => void, ms: number) => () => void
let clock: Clock | null = null
export function setCaretClock(next: Clock | null): void {
  clock = next
}
const blinking = ViewPlugin.fromClass(
  class {
    private stop = (): void => undefined
    constructor(private readonly view: EditorView) {
      this.shown()
    }
    update(update: ViewUpdate) {
      if (update.focusChanged || update.transactions.some((one) => one.selection)) this.shown()
    }
    destroy() {
      this.stop()
    }
    private shown() {
      this.stop()
      let seen = false
      const turn = () => {
        seen = !seen
        for (const carets of this.view.scrollDOM.querySelectorAll<HTMLElement>(':scope > .cm-cursorLayer'))
          carets.style.visibility = seen ? '' : 'hidden'
      }
      turn()
      if (this.view.hasFocus && clock) this.stop = clock(turn, BLINK)
    }
  },
)
const style = EditorView.baseTheme({
  '.cm-content:focus': { caretAnimation: 'manual' },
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
export const ordenSelection = (): Extension => [drawSelection({ cursorBlinkRate: 0 }), blinking, shapes, style]
