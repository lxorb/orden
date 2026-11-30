import { caretLine, documentOf, type EditorView, foldLines, spotOf, topLine } from '@orden/editor'
import { untrack } from 'svelte'
import { onceAFrame } from '../../platform/src/api'
import type { Tab } from '../../documents/src/api'
import { workspace } from '../../workspace/src/api'

class Placement {
  private readonly pending = new Map<EditorView, () => void>()
  remember(view: EditorView) {
    this.pending.get(view)?.()
  }
  follow(view: EditorView, showing: Tab): () => void {
    const id = showing.id
    const path = showing.path
    const live = showing.note.live
    const arrivals = showing.note.arrivals
    let placed = false
    const record = () => {
      if (!placed || view.scrollDOM.clientHeight === 0) return
      const tab = untrack(() => workspace.tabs.find((one) => one.id === id))
      if (tab?.path !== path || tab.note.arrivals !== arrivals) return
      if (documentOf(view) !== live) return
      tab.spot = spotOf(view)
      workspace.noteView(
        id,
        view.state.selection.main.head,
        view.scrollDOM.scrollTop,
        topLine(view),
        caretLine(view),
        foldLines(view.state),
      )
    }
    const soon = onceAFrame(record)
    this.pending.set(view, soon)
    const settled = requestAnimationFrame(() => {
      placed = true
    })
    view.scrollDOM.addEventListener('scroll', soon, { passive: true })
    return () => {
      cancelAnimationFrame(settled)
      soon.cancel()
      view.scrollDOM.removeEventListener('scroll', soon)
      placed = false
      this.pending.delete(view)
    }
  }
}
export const placement = new Placement()
