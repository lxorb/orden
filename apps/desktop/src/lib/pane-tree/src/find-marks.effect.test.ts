import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { EditorView } from '@orden/editor'
import { settle } from '../../../../test/effects/settle'
import type { Tab } from '../../documents/src/api'

Element.prototype.scrollIntoView = () => undefined
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
const { openFind } = await import('@orden/editor')
const { workspace } = await import('../../workspace/src/api')
const { views } = await import('../../panes/src/api')
const { viewport } = await import('../../ui-kit/src/api')
await import('../../features')
const { PaneTree } = await import('./api')
let target: HTMLElement
let shown: ReturnType<typeof mount> | null = null
let one: Tab
let two: Tab
const front = (): EditorView => views.of(workspace.panes.focusedId)!
const marks = (view: EditorView) => view.dom.querySelectorAll('.cm-searchMatch').length
const bar = () => target.querySelector<HTMLInputElement>('.findbar input')
const settled = (check: () => void) =>
  vi.waitFor(() => {
    flushSync()
    check()
  })
async function found(): Promise<EditorView> {
  const view = front()
  view.dispatch({ selection: { anchor: 0, head: 5 } })
  openFind(view)
  await settled(() => {
    expect(bar()?.value).toBe('tulip')
    expect(marks(view)).toBe(2)
  })
  return view
}
beforeEach(async () => {
  viewport.device = 'desktop'
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  target = document.createElement('div')
  document.body.append(target)
  workspace.openBlank('One', 'tulip and tulip.')
  one = workspace.active!
  workspace.openBlank('Two', 'a tulip in the second note.')
  two = workspace.active!
  workspace.activate(one.id)
  shown = mount(PaneTree, { target, props: { frame: workspace.panes.frame } })
  await settled(() => {
    expect(front().state.doc.toString()).toBe('tulip and tulip.')
  })
})
afterEach(() => {
  if (shown) void unmount(shown, { outro: false })
  shown = null
  target.remove()
  workspace.panes.focused.stacked = false
  workspace.tabs = []
})
test('closing the bar takes the marks and hands the keyboard to the note', async () => {
  const view = await found()
  bar()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await settled(() => {
    expect(bar()).toBeNull()
  })
  await settle()
  expect(marks(view)).toBe(0)
  expect(view.hasFocus).toBe(true)
})
test('a tab left with the bar up comes back with neither bar nor marks, and the keyboard goes to the note in front', async () => {
  const view = await found()
  bar()!.focus()
  workspace.activate(two.id)
  await settle()
  expect(bar()).toBeNull()
  expect(marks(view)).toBe(0)
  expect(front()).not.toBe(view)
  expect(front().hasFocus).toBe(true)
  workspace.activate(one.id)
  await settle()
  expect(front()).toBe(view)
  expect(bar()).toBeNull()
  expect(marks(view)).toBe(0)
  expect(marks(await found())).toBe(2)
})
test('a tab left with the bar up leaves the keyboard in a field outside the pane', async () => {
  await found()
  const field = document.body.appendChild(document.createElement('input'))
  field.focus()
  workspace.activate(two.id)
  await settle()
  expect(bar()).toBeNull()
  expect(document.activeElement).toBe(field)
  field.remove()
})
test('reading a note and coming back leaves neither bar nor marks', async () => {
  await found()
  one.reading = true
  await settle()
  expect(bar()).toBeNull()
  one.reading = false
  await settled(() => {
    expect(front().state.doc.toString()).toBe('tulip and tulip.')
  })
  await settle()
  expect(bar()).toBeNull()
  expect(marks(front())).toBe(0)
})
test('another note in the same tab closes the bar with the marks', async () => {
  await found()
  one.note = two.note
  await settle()
  expect(front().state.doc.toString()).toBe('a tulip in the second note.')
  expect(bar()).toBeNull()
  expect(marks(front())).toBe(0)
})
test('the next column of a stack takes neither bar nor marks along', async () => {
  workspace.panes.focused.stacked = true
  await settled(() => {
    expect(target.querySelectorAll('.column')).toHaveLength(2)
    expect(front().state.doc.toString()).toBe('tulip and tulip.')
  })
  await found()
  for (const next of [two, one]) {
    workspace.activate(next.id)
    await settled(() => {
      expect(front().state.doc.toString()).toBe(next.doc)
    })
    await settle()
    expect(bar()).toBeNull()
    expect(target.querySelectorAll('.cm-searchMatch')).toHaveLength(0)
  }
})
