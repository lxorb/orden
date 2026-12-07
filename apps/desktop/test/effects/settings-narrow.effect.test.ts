import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test } from 'vitest'
import SettingsPanel from '../../src/lib/settings/src/SettingsPanel.svelte'
import { providePort } from '@orden/contracts'
import { settings } from '../../src/lib/settings/src/api'
import { viewport } from '../../src/lib/ui-kit/src/viewport.svelte'

providePort('settings.window', settings)
Element.prototype.animate = () => ({ finished: Promise.resolve(), cancel: () => undefined }) as unknown as Animation
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  viewport.narrow = false
})
function open(narrow: boolean) {
  viewport.narrow = narrow
  settings.section = 'appearance'
  settings.listing = false
  shown = mount(SettingsPanel, { target: document.body })
  flushSync()
  return document.querySelector('[role="region"][aria-label="Settings"]')
}
test('a narrow window shows the list or a pane, one at a time, with a way back', () => {
  const sheet = open(true)
  expect(sheet?.classList.contains('phone')).toBe(true)
  expect(sheet?.querySelector('nav')).toBeNull()
  expect(sheet?.querySelector('.body')).not.toBeNull()
  sheet?.querySelector<HTMLButtonElement>('header .orden-glyph')?.click()
  flushSync()
  expect(settings.listing).toBe(true)
  expect(sheet?.querySelector('nav')).not.toBeNull()
  expect(sheet?.querySelector('.body')).toBeNull()
})
test('a wide window shows the list and the pane side by side', () => {
  const sheet = open(false)
  expect(sheet?.classList.contains('phone')).toBe(false)
  expect(sheet?.querySelector('nav')).not.toBeNull()
  expect(sheet?.querySelector('.body')).not.toBeNull()
})
test('a tab too narrow for both, in a wide window, shows them one at a time too', () => {
  const was = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('sheet') ? 420 : 0
    },
  })
  try {
    const sheet = open(false)
    expect(sheet?.classList.contains('phone')).toBe(true)
    expect(sheet?.querySelector('nav')).toBeNull()
    expect(sheet?.querySelector('header .orden-glyph')).not.toBeNull()
  } finally {
    if (was) Object.defineProperty(HTMLElement.prototype, 'clientWidth', was)
    else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
  }
})
test('a page pushed on a phone holds its pane alone: no header of its own, no list', () => {
  settings.section = 'appearance'
  settings.listing = false
  shown = mount(SettingsPanel, { target: document.body, props: { paged: true } })
  flushSync()
  const sheet = document.querySelector('[role="region"][aria-label="Settings"]')
  expect(sheet?.querySelector('header')).toBeNull()
  expect(sheet?.querySelector('nav')).toBeNull()
  expect(sheet?.querySelector('.body')).not.toBeNull()
})
test('and the search page holds the field alone, whose hits push their own page', () => {
  settings.paged = { section: null, search: true }
  shown = mount(SettingsPanel, { target: document.body, props: { paged: true, searching: true } })
  flushSync()
  const sheet = document.querySelector('[role="region"][aria-label="Settings"]')
  expect(sheet?.querySelector('.search input')).not.toBeNull()
  expect(sheet?.querySelector('.item')).toBeNull()
  expect(sheet?.querySelector('.body')).toBeNull()
  settings.paged = null
})
