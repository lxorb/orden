// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { createEditor } from '../editor'
import { HeldState } from '../held'
import { SharedDoc } from '../shared'
import { keptViews } from '../../test/views'

const open = keptViews()
test('a note dropped just before the pane moves to another note is linked in its own note', async () => {
  const first = new SharedDoc('mine ')
  const second = new SharedDoc('theirs ')
  const view = createEditor({
    parent: document.body,
    shared: first,
    selection: { anchor: 0 },
    carriedNotes: () => ['Plan.md'],
  })
  open.push(view)
  Object.assign(view, { posAtCoords: () => 5 })
  view.contentDOM.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }))
  HeldState.left(first, view)
  view.destroy()
  open.push(createEditor({ parent: document.body, shared: second }))
  await import('./note-links')
  for (let round = 0; round < 5; round++) await Promise.resolve()
  expect(second.text.toString()).toBe('theirs ')
  expect(first.text.toString()).toContain('Plan')
})
