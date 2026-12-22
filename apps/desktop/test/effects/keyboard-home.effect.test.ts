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
    const paged = command === 'keyboard_back' || command === 'keyboard_went'
    return Promise.resolve(paged ? pageTakesIt : undefined)
  },
}))
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
const { overlays } = await import('../../src/lib/ui-kit/src/overlays')
await import('../../src/lib/ui-controls/src/keyboard-home')
const { adrift, pressedThrough } = await import('../../src/lib/ui-controls/src/api')
let editor: EditorView
let terminal: HTMLTextAreaElement
let place: HTMLElement
async function awayAndBack(lost: boolean, landed: Element) {
  window.dispatchEvent(new FocusEvent('blur'))
  if (lost) (document.activeElement as HTMLElement | null)?.blur()
  const having = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  window.dispatchEvent(new FocusEvent('focus'))
  await vi.waitFor(() => expect(document.activeElement).toBe(landed))
  having.mockRestore()
}
function layer(): () => void {
  const box = document.createElement('div')
  box.className = 'orden-layer'
  const field = document.createElement('input')
  box.append(field)
  document.body.append(box)
  const off = overlays.show(() => undefined)
  field.focus()
  return () => {
    off()
    box.remove()
  }
}
beforeEach(() => {
  place = document.createElement('div')
  place.dataset.region = 'editor'
  document.body.append(place)
  editor = createEditor({ parent: place, doc: 'Words' })
  terminal = document.createElement('textarea')
  terminal.className = 'xterm-helper-textarea'
  place.append(terminal)
  pageTakesIt = false
  window.dispatchEvent(new FocusEvent('blur'))
  document.documentElement.removeAttribute('data-keyboard-in-page')
  asked.length = 0
})
afterEach(() => {
  editor.destroy()
  place.remove()
  ;(document.activeElement as HTMLElement | null)?.blur()
})
test('the window coming back puts the keyboard back in the note', async () => {
  editor.focus()
  await awayAndBack(true, editor.contentDOM)
})
test('and in the terminal', async () => {
  terminal.focus()
  await awayAndBack(true, terminal)
})
test('an element the engine kept is left alone', async () => {
  terminal.focus()
  await awayAndBack(false, terminal)
})
test('the crate hears once that the keyboard is in the page, and again after it left', async () => {
  terminal.focus()
  editor.focus()
  await settle()
  expect(asked.filter((one) => one === 'keyboard_here')).toHaveLength(1)
  window.dispatchEvent(new FocusEvent('blur'))
  await settle()
  expect(asked).toContain('keyboard_went')
  terminal.focus()
  await settle()
  expect(asked.filter((one) => one === 'keyboard_here')).toHaveLength(2)
})
test('a site taking the keyboard is known to the page, until a person takes it back', async () => {
  terminal.focus()
  pageTakesIt = true
  window.dispatchEvent(new FocusEvent('blur'))
  await vi.waitFor(() => expect(document.documentElement.hasAttribute('data-keyboard-in-page')).toBe(true))
  editor.focus()
  expect(document.documentElement.hasAttribute('data-keyboard-in-page')).toBe(false)
})
test('a layer closing gives the keyboard back to the note it was in', async () => {
  editor.focus()
  const close = layer()
  expect(adrift(document.activeElement)).toBe(false)
  close()
  await vi.waitFor(() => {
    expect(asked).toContain('keyboard_back')
    expect(document.activeElement).toBe(editor.contentDOM)
  })
})
test('at the caret the note has, before a key can land anywhere else in it', async () => {
  editor.focus()
  editor.dispatch({ selection: { anchor: 3 } })
  let caret = -1
  const landed = () => {
    const at = getSelection()
    if (at?.anchorNode) caret = editor.posAtDOM(at.anchorNode, at.anchorOffset)
  }
  const close = layer()
  editor.contentDOM.addEventListener('orden-keyboard-home', landed)
  getSelection()?.collapse(editor.contentDOM, 0)
  close()
  await vi.waitFor(() => expect(caret).toBe(3))
})
test('or to the site that had it, which the crate hands it to', async () => {
  terminal.focus()
  pageTakesIt = true
  const close = layer()
  close()
  await vi.waitFor(() => expect(asked).toContain('keyboard_back'))
  await settle()
  expect(document.activeElement).toBe(document.body)
})
test('a site still out of sight keeps the keyboard owed to it however long it takes to be shown', async () => {
  terminal.focus()
  pageTakesIt = true
  const close = layer()
  close()
  await vi.waitFor(() => expect(asked).toContain('keyboard_back'))
  const having = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  await idle(1500)
  expect(document.activeElement).toBe(document.body)
  having.mockRestore()
})
test('a layer that put the keyboard somewhere on its way out leaves it there', async () => {
  editor.focus()
  const close = layer()
  const name = document.createElement('input')
  document.body.append(name)
  close()
  name.focus()
  await idle(100)
  expect(asked).not.toContain('keyboard_back')
  expect(document.activeElement).toBe(name)
  name.remove()
})
test('a button pressed on the way to a menu is not where the keyboard was', async () => {
  terminal.focus()
  const button = document.createElement('button')
  document.body.append(button)
  window.dispatchEvent(new PointerEvent('pointerdown'))
  button.focus()
  const close = layer()
  close()
  await vi.waitFor(() => expect(document.activeElement).toBe(terminal))
  button.remove()
})
test('what a press only passes through, and where the keyboard is nowhere', () => {
  for (const tag of ['button', 'a', 'summary', 'select']) {
    const one = document.createElement(tag)
    if (tag === 'a') one.setAttribute('href', '#')
    expect(pressedThrough(one), tag).toBe(true)
  }
  const tab = document.createElement('div')
  tab.setAttribute('role', 'tab')
  expect(pressedThrough(tab)).toBe(true)
  expect(pressedThrough(document.createElement('textarea'))).toBe(false)
  expect(pressedThrough(editor.contentDOM)).toBe(false)
  expect(adrift(null)).toBe(true)
  expect(adrift(document.body)).toBe(true)
  expect(adrift(document.createElement('input'))).toBe(true)
  expect(adrift(terminal)).toBe(false)
})
