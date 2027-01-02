// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { createEditor, loadBlockHandles } from '../editor'
import { HeldState } from '../held'
import { SharedDoc } from '../shared'
import { keptViews } from '../../test/views'

const open = keptViews()
test('the handles come into a note that is open, and into one that is held, as soon as the pointer moves', async () => {
  const note = new SharedDoc('one\n\ntwo\n')
  const held = HeldState.waiting(note, createEditor({ parent: document.body, doc: 'one\n\ntwo\n' }).state)
  const view = createEditor({ parent: document.body, shared: note })
  open.push(view)
  const drawn = () => view.dom.querySelectorAll('.orden-block-handle').length
  expect(drawn()).toBe(0)
  view.contentDOM.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
  await loadBlockHandles()
  expect(drawn()).toBe(2)
  const shown = held.show(document.body)
  open.push(shown)
  expect(shown.dom.querySelectorAll('.orden-block-handle')).toHaveLength(2)
})
test('a block carried while the pane moves to another note is let go, and neither note changes', async () => {
  await loadBlockHandles()
  const mine = 'one\n\ntwo\n\nthree\n'
  const theirs = 'alpha\n\nbeta\n\ngamma\n\ndelta\n'
  const first = new SharedDoc(mine)
  const second = new SharedDoc(theirs)
  const view = createEditor({ parent: document.body, shared: first, selection: { anchor: 0 } })
  open.push(view)
  Object.assign(view, {
    posAtCoords: ({ y }: { y: number }) => (y > 50 ? view.state.doc.length : 0),
    lineBlockAt: () => ({ top: 0, bottom: 10 }),
  })
  const handle = view.dom.querySelector<HTMLElement>('.orden-block-handle')
  if (!handle) throw new Error('no block handle drawn')
  handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientY: 0 }))
  HeldState.left(first, view)
  view.destroy()
  const next = createEditor({ parent: document.body, shared: second })
  open.push(next)
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 100 }))
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientY: 100 }))
  expect(next.state.doc.toString()).toBe(theirs)
  expect(second.text.toString()).toBe(theirs)
  expect(first.text.toString()).toBe(mine)
})
