import { untrack } from 'svelte'
import { HeldState, letGo, type SharedDoc, type StateView } from '@orden/editor'

const FOLD_AFTER = 24

interface Note {
  readonly live: SharedDoc
}
export interface NoteTab {
  readonly note: Note
}
export class Handoff {
  private owed = false
  private to: { focus(): void } | null = null
  left() {
    if (this.to) this.to.focus()
    else this.owed = true
    queueMicrotask(() => (this.owed = false))
  }
  came(view: { focus(): void }) {
    if (this.owed) view.focus()
    else this.to = view
    this.owed = false
    queueMicrotask(() => (this.to = null))
  }
}
export class Parked<T extends NoteTab = NoteTab> {
  private readonly kept = new Map<T, { readonly note: Note; readonly state: HeldState }>()
  private open = true
  constructor(private readonly wanted: (tab: T) => boolean) {}
  park(tab: T, note: Note, view: StateView) {
    if (this.open && this.wanted(tab)) {
      const state = HeldState.shownIn(note.live, view)
      state.take(view)
      this.kept.set(tab, { note, state })
    }
    letGo(view)
  }
  resume(tab: T, view: StateView): boolean {
    const one = this.kept.get(tab)
    this.kept.delete(tab)
    if (one?.note !== untrack(() => tab.note)) {
      one?.state.release()
      return false
    }
    one.state.unplace()
    one.state.give(view)
    return true
  }
  shut() {
    this.open = false
    this.keepOnly([])
  }
  keepOnly(tabs: readonly T[]) {
    for (const [tab, { state }] of this.kept) {
      if (tabs.includes(tab)) continue
      state.release()
      this.kept.delete(tab)
    }
  }
}
interface Folding {
  readonly scrollDOM: HTMLElement
  readonly contentDOM: HTMLElement
  readonly hasFocus: boolean
  readonly composing: boolean
  readonly state: { readonly selection: { readonly main: { readonly empty: boolean } } }
}
export function foldsKeyboard(view: Folding): () => void {
  let from: number | null = null
  const over = new AbortController()
  const on = { passive: true, signal: over.signal }
  const start = (event: TouchEvent) => {
    from = event.touches.length === 1 ? (event.touches[0]?.clientY ?? null) : null
  }
  const move = (event: TouchEvent) => {
    const y = event.touches[0]?.clientY
    if (from === null || y === undefined || y - from < FOLD_AFTER) return
    from = null
    if (view.hasFocus && !view.composing && view.state.selection.main.empty) view.contentDOM.blur()
  }
  const end = () => (from = null)
  view.scrollDOM.addEventListener('touchstart', start, on)
  view.scrollDOM.addEventListener('touchmove', move, on)
  view.scrollDOM.addEventListener('touchend', end, on)
  view.scrollDOM.addEventListener('touchcancel', end, on)
  return () => over.abort()
}
