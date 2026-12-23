import { createEditor, type EditorView } from '@orden/editor'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { idle, settle } from './settle'

const asked: string[] = []
let pageTakesIt = false
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  invoke: (command: string) => {
    asked.push(command)
    return Promise.resolve(command === 'keyboard_back' || command === 'keyboard_went' ? pageTakesIt : undefined)
  },
}))
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
Element.prototype.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList
const { overlays } = await import('../../src/lib/ui-kit/src/overlays')
await import('../../src/lib/ui-controls/src/keyboard-home')
const { caretAfterPaint } = await import('../../src/lib/app-support')
const { focusEditor, stepRegionFocus, workspace } = await import('../../src/lib/workspace/src/api')
let editor: EditorView
let terminal: HTMLTextAreaElement
const focused = () => document.activeElement
function added(tag: string): HTMLElement {
  const one = document.body.appendChild(document.createElement(tag))
  one.tabIndex = 0
  return one
}
function layer(): () => void {
  const box = added('div')
  box.className = 'orden-layer'
  const field = box.appendChild(document.createElement('input'))
  const off = overlays.show(() => undefined)
  field.focus()
  return () => {
    off()
    box.remove()
  }
}
beforeEach(() => {
  const place = added('div')
  place.dataset.region = 'editor'
  editor = createEditor({ parent: place, doc: 'Words' })
  terminal = place.appendChild(document.createElement('textarea'))
  terminal.className = 'xterm-helper-textarea'
  pageTakesIt = false
  window.dispatchEvent(new FocusEvent('blur'))
  asked.length = 0
})
afterEach(() => {
  editor.destroy()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})
test('the window coming back puts the keyboard back in the note or the terminal it was in', async () => {
  for (const had of [editor.contentDOM, terminal]) {
    had.focus()
    window.dispatchEvent(new FocusEvent('blur'))
    had.blur()
    const having = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    window.dispatchEvent(new FocusEvent('focus'))
    await vi.waitFor(() => expect(focused()).toBe(had))
    having.mockRestore()
  }
})
test('a layer closing gives the keyboard back to the note, though a button was pressed on the way to it', async () => {
  editor.focus()
  window.dispatchEvent(new PointerEvent('pointerdown'))
  added('button').focus()
  layer()()
  await vi.waitFor(() => expect(focused()).toBe(editor.contentDOM))
})
test('or to the site that had it, however long that takes to be shown', async () => {
  terminal.focus()
  pageTakesIt = true
  layer()()
  await vi.waitFor(() => expect(asked).toContain('keyboard_back'))
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  await idle(1500)
  expect(focused()).toBe(document.body)
})
test('a layer that put the keyboard somewhere on its way out leaves it there', async () => {
  editor.focus()
  const close = layer()
  const name = added('input')
  close()
  name.focus()
  await idle(100)
  expect(focused()).toBe(name)
})
test.each([
  ['a key', () => new KeyboardEvent('keydown', { key: 'q', bubbles: true })],
  ['composed text', () => new CompositionEvent('compositionstart', { bubbles: true })],
])('%s that comes before the switched tab has its caret lands in that tab', async (_, typed) => {
  const strip = added('button')
  strip.focus()
  const taken = vi.fn(() => terminal.focus())
  const gone = vi.fn()
  caretAfterPaint(gone)()
  const stop = caretAfterPaint(taken)
  expect(focused()).toBe(strip)
  strip.dispatchEvent(typed())
  expect(focused()).toBe(terminal)
  await settle()
  expect(taken).toHaveBeenCalledOnce()
  expect(gone).not.toHaveBeenCalled()
  stop()
})
test('with three panes the keyboard goes to the note and the tabs of the one in use', () => {
  document.body.replaceChildren()
  workspace.panes.split('row')
  workspace.panes.split('row')
  const panes = workspace.panes.all.map((one) => one.id)
  expect(panes).toHaveLength(3)
  for (const id of panes) {
    const box = added('div')
    box.dataset.pane = id
    for (const region of ['tabs', 'editor']) {
      const part = box.appendChild(document.createElement('div'))
      part.dataset.region = region
      part.append(document.createElement('button'))
    }
  }
  const at = () => {
    const part = focused()?.closest<HTMLElement>('[data-region]')
    return [part?.closest<HTMLElement>('[data-pane]')?.dataset.pane, part?.dataset.region]
  }
  for (const id of panes) {
    workspace.panes.focus(id)
    expect(focusEditor()).toBe(true)
    expect(at()).toEqual([id, 'editor'])
    stepRegionFocus(-1)
    expect(at()).toEqual([id, 'tabs'])
  }
})
test('F6 walks the regions round, past one that is shut, with the note and its header one stop', () => {
  const region = (name: string) => {
    const box = added('div')
    box.dataset.region = name
    box.append(document.createElement('button'))
    return box
  }
  document.body.replaceChildren()
  const at = () => focused()?.closest<HTMLElement>('[data-region]')?.dataset.region
  region('tabs')
  const head = added('div')
  head.setAttribute('data-note-head', '')
  const share = head.appendChild(document.createElement('button'))
  region('editor')
  region('status')
  const right = region('right')
  share.focus()
  const walked = [1, 1, 1].map((way) => (stepRegionFocus(way as 1), at()))
  expect(walked).toEqual(['status', 'right', 'tabs'])
  right.setAttribute('inert', '')
  stepRegionFocus(-1)
  expect(at()).toBe('status')
})
