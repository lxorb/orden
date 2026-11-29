import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view'

const asked = StateEffect.define()
const MARK = Decoration.set(Decoration.line({}).range(0))
const turned = StateField.define<boolean>({
  create: () => false,
  update: (value, transaction) => (transaction.effects.some((one) => one.is(asked)) ? !value : value),
  provide: (field) => EditorView.decorations.from(field, (on) => (on ? MARK : Decoration.none)),
})
const pending = new WeakSet<EditorView>()
export function measureAgain(view: EditorView): void {
  if (pending.has(view)) return
  pending.add(view)
  queueMicrotask(() => {
    pending.delete(view)
    if (!view.dom.isConnected) return
    if (view.state.field(turned, false) === undefined) view.requestMeasure()
    else view.dispatch({ effects: asked.of(null) })
  })
}
const blocks = ViewPlugin.fromClass(
  class {
    private readonly heights = new WeakMap<Element, number>()
    private readonly sizes: ResizeObserver | null
    constructor(private readonly view: EditorView) {
      this.sizes = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => this.resized(entries)) : null
      this.watch()
    }
    update() {
      this.watch()
    }
    destroy() {
      this.sizes?.disconnect()
    }
    private watch() {
      if (!this.sizes) return
      for (const one of this.view.contentDOM.querySelectorAll(':scope > :not(.cm-line)')) this.sizes.observe(one)
    }
    private resized(entries: readonly ResizeObserverEntry[]) {
      let moved = false
      for (const { target, contentRect } of entries) {
        if (target.parentNode !== this.view.contentDOM) {
          this.sizes?.unobserve(target)
          this.heights.delete(target)
          continue
        }
        if (this.heights.get(target) !== contentRect.height) moved = true
        this.heights.set(target, contentRect.height)
      }
      if (moved) measureAgain(this.view)
    }
  },
)
export const measuring = [turned, blocks]
