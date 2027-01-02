import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { machine } from '../../../../test/machine'

vi.mock('../../platform/src/tauri', () => machine())
Element.prototype.scrollIntoView = () => undefined
Element.prototype.getClientRects = () => [new DOMRect()] as unknown as DOMRectList
const { focusShown, workspace } = await import('../../workspace/src/api')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
let target: HTMLElement
beforeEach(() => {
  viewport.device = 'desktop'
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  target.remove()
  workspace.tabs = []
})
test('a keyboard that lost its place goes back to the note it was in, not to the pane under the pointer', () => {
  workspace.openBlank('One', 'The first note.')
  const written = workspace.panes.focusedId
  workspace.split('row')
  const pointed = workspace.panes.focusedId
  target.innerHTML = [written, pointed]
    .map(
      (id) =>
        `<div data-pane="${id}"><div data-region="editor"><div class="cm-content" contenteditable="true" tabindex="0"></div></div></div>`,
    )
    .join('')
  workspace.focusPane(written)
  workspace.panes.pointAt(pointed)
  expect(focusShown()).toBe(true)
  expect(document.activeElement).toBe(target.querySelector(`[data-pane="${written}"] .cm-content`))
  expect(workspace.panes.focusedId).toBe(pointed)
})
test('the page of the tab in front has the keyboard of its pane, and a note beside it its own', () => {
  workspace.openPage('https://example.com/')
  const page = workspace.active?.id ?? ''
  target.innerHTML = `<div data-web-tab="${page}"><embed tabindex="-1"></div><button>Over</button>`
  target.querySelector('button')?.focus()
  expect(focusShown('page')).toBe(true)
  expect(document.activeElement).toBe(target.querySelector('embed'))
})
