import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import ContextMenu from '../../src/lib/context-menu/src/ContextMenu.svelte'
import { fieldEntries, showFieldMenu } from '../../src/lib/context-menu/src/field-menu'
import { menu, type MenuItem } from '../../src/lib/ui-kit/src/api'
import { settle } from './settle'

const written: unknown[] = []
let field: HTMLInputElement
let shown: ReturnType<typeof mount>
beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- standing in for the command the app calls
  document.execCommand = (_command, _ui, text) => {
    written.push(text)
    return false
  }
  written.length = 0
  field = document.body.appendChild(document.createElement('input'))
  field.value = 'hello world'
  field.focus()
  field.setSelectionRange(0, 5)
  shown = mount(ContextMenu, { target: document.body })
})
afterEach(() => {
  menu.hide()
  flushSync()
  void unmount(shown)
  document.body.replaceChildren()
})
const rows = () => fieldEntries(field).filter((one): one is MenuItem => one !== null)
function press(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  field.dispatchEvent(event)
  flushSync()
  return event
}
test.each([
  ['a selection', () => undefined, ['Cut', 'Copy', 'Paste', 'Select all']],
  ['no selection', () => field.setSelectionRange(3, 3), ['Paste', 'Select all']],
  ['a field that may not be changed', () => (field.readOnly = true), ['Copy', 'Select all']],
  ['a password, never cut or copied', () => (field.type = 'password'), ['Paste', 'Select all']],
])('%s offers only what it can do', (_, set, offered) => {
  set()
  expect(rows().flatMap((one) => (one.disabled ? [] : [one.label]))).toEqual(offered)
})
test('paste writes the clipboard over the selection', async () => {
  vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve('bye') } })
  rows()[2]?.run()
  await vi.waitFor(() => expect(field.value).toBe('bye world'))
  vi.unstubAllGlobals()
})
test('paste writes nowhere once its field is gone', async () => {
  vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve('bye') } })
  rows()[2]?.run()
  field.remove()
  document.body.appendChild(document.createElement('input')).focus()
  await settle()
  expect(written).toEqual([])
  expect(field.value).toBe('hello world')
  vi.unstubAllGlobals()
})
test('the field keeps the keyboard under its menu, which takes its own keys and no letter', () => {
  const reached: string[] = []
  field.addEventListener('keydown', (event) => reached.push(event.key))
  const open = () => {
    showFieldMenu(new MouseEvent('contextmenu', { clientX: 10, clientY: 10 }), field)
    flushSync()
  }
  open()
  expect(document.activeElement).toBe(field)
  press('ArrowUp')
  press('Enter')
  expect(menu.open).toBe(false)
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, 11])
  open()
  press('Escape')
  expect(menu.open).toBe(false)
  open()
  expect(press('a').defaultPrevented).toBe(false)
  expect(menu.open).toBe(false)
  expect(reached).toEqual(['a'])
})
