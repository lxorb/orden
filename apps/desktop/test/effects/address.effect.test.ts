import type { HalfTyped } from '@orden/scan/typed'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { overlays } from '../../src/lib/ui-kit/src/api'
import AddressField from '../../src/lib/web-tab/src/AddressField.svelte'
import { idle } from './settle'

vi.mock('../../src/lib/link-index/src/api', () => ({
  links: {
    rootOf: () => '/space',
    websitesHere: new Map([['Uni/Moodle.url', { address: 'https://moodle.example/my/', favicon: null }]]),
    faviconOf: () => null,
    shortcutOf: () => null,
    iconOf: () => null,
    tintOf: () => null,
  },
}))
const held = { halfTyped: null as HalfTyped | null, keyboard: null as 'address' | null }
let app: ReturnType<typeof mount> | null = null
let gone: string[]
function bar(more: Record<string, unknown> = {}) {
  if (app) void unmount(app)
  document.body.replaceChildren()
  const props = { resting: '', address: '', book: 'tests', held, ontyping: () => undefined, ...more }
  app = mount(AddressField, { target: document.body, props: { ...props, onenter: (to: string) => gone.push(to) } })
  flushSync()
}
beforeEach(() => {
  held.halfTyped = null
  gone = []
})
afterEach(async () => {
  if (app) await unmount(app)
  app = null
})
const field = () => document.querySelector('input')!
function type(words: string, caret = words.length) {
  field().focus()
  flushSync()
  field().value = words
  field().setSelectionRange(caret, caret)
  field().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  field().dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }))
  flushSync()
}
function press(key: string) {
  field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}
test('half-typed words and the caret come back to the field and to its tab', () => {
  bar()
  type('weather in zur', 8)
  field().blur()
  flushSync()
  expect(field().value).toBe('weather in zur')
  bar()
  field().focus()
  flushSync()
  expect([field().value, field().selectionStart, field().selectionEnd]).toEqual(['weather in zur', 8, 8])
})
test.each([
  ['Enter', ['example.org']],
  ['Escape', []],
])('%s leaves nothing half-typed behind', (key, went) => {
  bar()
  type('example.org')
  press(key)
  if (key === 'Escape') press(key)
  expect(gone).toEqual(went)
  bar()
  expect(held.halfTyped).toBeNull()
})
test('nothing typed is the whole address, selected', () => {
  bar({ address: 'https://example.com/page', held: undefined })
  field().focus()
  flushSync()
  expect(field().value).toBe('https://example.com/page')
  expect([field().selectionStart, field().selectionEnd]).toEqual([0, field().value.length])
})
test('a new tab takes the keyboard to its address, but never from a menu', async () => {
  bar()
  const menu = document.body.appendChild(document.createElement('button'))
  for (const opens of [true, false]) {
    menu.focus()
    window.dispatchEvent(new PointerEvent('pointerdown'))
    ;(app as unknown as { take(): void }).take()
    const shut = opens ? overlays.show(() => undefined) : () => undefined
    if (opens) menu.focus()
    window.dispatchEvent(new PointerEvent('pointerup'))
    await idle(0)
    expect(document.activeElement).toBe(opens ? menu : field())
    shut()
  }
})
test('a saved website is offered by its name and opened as the note it is, never in a private tab', () => {
  const opened: string[] = []
  const options = () => [...document.querySelectorAll('[role="option"]')]
  bar({ onnote: (path: string) => opened.push(path) })
  type('moo')
  expect(options()[0]?.textContent).toContain('Moodle')
  press('ArrowDown')
  press('Enter')
  expect(opened).toEqual(['/space/Uni/Moodle.url'])
  bar({ held: undefined })
  type('moo')
  expect(options()).toEqual([])
})
