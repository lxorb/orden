// @vitest-environment jsdom
import { createEditor, documentOf, SharedDoc } from '@orden/editor'
import { expect, test } from 'vitest'
import { Parked } from './editor-states'

const shown = (live: SharedDoc) => createEditor({ parent: document.body, shared: live })
const tabOn = (text: string) => ({ note: { live: new SharedDoc(text) } })
function parked(text: string) {
  const tab = tabOn(text)
  const kept = new Parked((one) => one === tab)
  const view = shown(tab.note.live)
  view.dispatch({ selection: { anchor: 3 } })
  kept.park(tab, tab.note, view)
  return { tab, kept, view }
}
test('an editor put away hears every change made to its note, and comes back where its caret was', () => {
  const { tab, kept, view } = parked('one two')
  expect(documentOf(view)).toBeNull()
  tab.note.live.became('one two three', 'here')
  const again = kept.resume(tab, document.body)!
  expect(again.state.doc.toString()).toBe('one two three')
  expect(again.state.selection.main.head).toBe(3)
  expect(tab.note.live.panes).toBe(1)
})
test('a tab that shows another note now is not given the old one back', () => {
  const { tab, kept } = parked('First')
  const first = tab.note.live
  tab.note = { live: new SharedDoc('Second') }
  expect(kept.resume(tab, document.body)).toBeNull()
  expect(first.panes).toBe(0)
})
test('a tab that closes lets its note go, and so does the pane', () => {
  const { tab, kept } = parked('Alpha')
  expect(tab.note.live.panes).toBe(1)
  kept.keepOnly([tab])
  expect(tab.note.live.panes).toBe(1)
  kept.shut()
  expect(tab.note.live.panes).toBe(0)
  kept.park(tab, tab.note, shown(tab.note.live))
  expect(tab.note.live.panes).toBe(0)
})
