import { documentOf, editorState, SharedDoc, StateEffect, type StateView, type TransactionSpec } from '@orden/editor'
import { expect, test } from 'vitest'
import { Parked } from './editor-states'

class Surface implements StateView {
  readonly scrollDOM = { scrollTop: 0 }
  state
  constructor(live: SharedDoc) {
    this.state = editorState({ shared: live })
    live.join(this)
  }
  setState(next: typeof this.state) {
    this.state = next
  }
  dispatch(spec: TransactionSpec) {
    this.state = this.state.update(spec).state
  }
  scrollSnapshot() {
    return StateEffect.define<number>().of(0)
  }
}
const tabOn = (text: string) => ({ note: { live: new SharedDoc(text) } })
function parked(text: string) {
  const tab = tabOn(text)
  const kept = new Parked((one) => one === tab)
  const view = new Surface(tab.note.live)
  view.dispatch({ selection: { anchor: 3 } })
  kept.park(tab, tab.note, view)
  return { tab, kept, view }
}
test('an editor put away hears every change made to its note, and comes back where its caret was', () => {
  const { tab, kept, view } = parked('one two')
  expect(documentOf(view)).toBeNull()
  tab.note.live.replace('one two three')
  const again = new Surface(tab.note.live)
  expect(kept.resume(tab, again)).toBe(true)
  expect(again.state.doc.toString()).toBe('one two three')
  expect(again.state.selection.main.head).toBe(3)
  expect(tab.note.live.panes).toBe(1)
})
test('a tab that shows another note now is not given the old one back', () => {
  const { tab, kept } = parked('First')
  const first = tab.note.live
  tab.note = { live: new SharedDoc('Second') }
  const view = new Surface(tab.note.live)
  expect(kept.resume(tab, view)).toBe(false)
  expect(view.state.doc.toString()).toBe('Second')
  expect(first.panes).toBe(0)
})
test('a tab that closes lets its note go, and so does the pane', () => {
  const { tab, kept } = parked('Alpha')
  expect(tab.note.live.panes).toBe(1)
  kept.keepOnly([tab])
  expect(tab.note.live.panes).toBe(1)
  kept.shut()
  expect(tab.note.live.panes).toBe(0)
  const late = new Surface(tab.note.live)
  kept.park(tab, tab.note, late)
  expect(tab.note.live.panes).toBe(0)
})
