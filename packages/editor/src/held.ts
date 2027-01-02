import { type EditorState, Transaction, type TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { isExternal } from './external'
import { withLoadedParts } from './lazy-part'
import type { DocView, SharedDoc } from './shared'
import { flushTableEdits } from './table/widget'

export class HeldState implements DocView {
  private constructor(
    private readonly note: SharedDoc,
    private held: EditorState,
  ) {}
  static waiting(note: SharedDoc, state: EditorState): HeldState {
    const held = new HeldState(note, state)
    note.join(held)
    return held
  }
  static left(note: SharedDoc, view: DocView): HeldState {
    flushTableEdits()
    const held = new HeldState(note, view.state)
    note.handOver(view, held)
    return held
  }
  get state(): EditorState {
    return this.held
  }
  dispatch(spec: TransactionSpec) {
    const made = withLoadedParts(this.held).update(spec)
    this.held = made.state
    if (made.changes.empty || isExternal(made)) return
    const userEvent = made.annotation(Transaction.userEvent)
    this.note.local(made.changes, made.state.selection, this, userEvent)
  }
  show(parent: HTMLElement): EditorView {
    const view = new EditorView({ parent, state: withLoadedParts(this.held) })
    this.note.handOver(this, view)
    return view
  }
  release() {
    this.note.leave(this)
  }
}
