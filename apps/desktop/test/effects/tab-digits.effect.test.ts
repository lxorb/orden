import { createEditor, type EditorView } from '@orden/editor'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { withLook } from '../look'

const NAMES = ['One', 'Two', 'Three', 'Four', 'Five']
vi.hoisted(() => {
  Object.defineProperty(navigator, 'userAgent', {
    value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    configurable: true,
  })
})
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: withLook((command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    if (command === 'read_note') return Promise.resolve(`# ${path}`)
    return Promise.resolve(undefined)
  }),
}))
const { workspace } = await import('../../src/lib/workspace/src/api')
const { roving } = await import('../../src/lib/ui-kit/src/api')
const { shortcuts } = await import('../../src/lib/shortcuts/src/api')
function nothing() {
  return undefined
}
function windowHandler() {
  const handler = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return
    shortcuts.handle(event, { view: undefined, palette: nothing, fullscreen: nothing })
  }
  window.addEventListener('keydown', handler)
  return () => window.removeEventListener('keydown', handler)
}
function pressOn(target: Element, key: string, held: Partial<KeyboardEventInit> = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...held })
  target.dispatchEvent(event)
  return event
}
const altDigit = (target: Element, digit: number) =>
  pressOn(target, String(digit), { altKey: true, code: `Digit${digit}` })
const inFront = () => workspace.tabs.find((tab) => tab.id === workspace.activeTabId)?.shown
let editor: EditorView | undefined
let unhandle: () => void
function writing() {
  const parent = document.createElement('div')
  document.body.append(parent)
  editor = createEditor({ parent, doc: 'Words' })
  return editor.contentDOM
}
beforeEach(async () => {
  workspace.changeSpaces(() => [{ id: 's', name: 'space', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.panes.collapse()
  for (const name of NAMES) await workspace.open(`/space/${name}.md`)
  unhandle = windowHandler()
})
afterEach(() => {
  unhandle()
  editor?.destroy()
  editor = undefined
  document.body.replaceChildren()
  workspace.tabs = []
})
test('Alt+3 is the third tab and Alt+0 the last, from inside a note', () => {
  const note = writing()
  expect(inFront()).toBe('Five')
  const third = altDigit(note, 3)
  expect(inFront()).toBe('Three')
  expect(third.defaultPrevented).toBe(true)
  altDigit(note, 0)
  expect(inFront()).toBe('Five')
  altDigit(note, 1)
  expect(inFront()).toBe('One')
  expect(editor?.state.doc.toString()).toBe('Words')
})
test('Alt+2 is the second tab from the file list too', () => {
  const list = document.createElement('ul')
  const row = document.createElement('button')
  row.className = 'orden-row'
  row.textContent = 'Two'
  list.append(row)
  document.body.append(list)
  const action = roving(list)
  row.focus()
  const second = altDigit(row, 2)
  expect(inFront()).toBe('Two')
  expect(second.defaultPrevented).toBe(true)
  action.destroy?.()
})
test('a place past the end is nothing, as it is in Chrome', () => {
  const note = writing()
  altDigit(note, 2)
  const ninth = altDigit(note, 9)
  expect(inFront()).toBe('Two')
  expect(ninth.defaultPrevented).toBe(true)
})
test('the ninth is the ninth, not the last', async () => {
  for (const name of ['Six', 'Seven', 'Eight', 'Nine', 'Ten']) {
    await workspace.open(`/space/${name}.md`)
  }
  altDigit(document.body, 9)
  expect(inFront()).toBe('Nine')
  altDigit(document.body, 0)
  expect(inFront()).toBe('Ten')
})
test('AltGr typing a character is the character, not a tab', () => {
  const note = writing()
  altDigit(note, 1)
  const at = pressOn(note, '@', { ctrlKey: true, altKey: true, code: 'Digit2' })
  expect(inFront()).toBe('One')
  expect(at.defaultPrevented).toBe(false)
})
test('a press an input method takes is its own', () => {
  const note = writing()
  altDigit(note, 1)
  pressOn(note, '3', { altKey: true, code: 'Digit3', isComposing: true, keyCode: 229 })
  expect(inFront()).toBe('One')
})
test('Ctrl+Alt and a digit are still there beside it', () => {
  pressOn(document.body, '4', { ctrlKey: true, altKey: true, code: 'Digit4' })
  expect(inFront()).toBe('Four')
})
