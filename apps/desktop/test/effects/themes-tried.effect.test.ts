import { providePort } from '@orden/contracts'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { settings } from '../../src/lib/settings/src/api'
import { store } from '../../src/lib/theme-looks/src/gallery/store.svelte'
import { picking, pickTheme } from '../../src/lib/theme-looks/src/picker/picking.svelte'
import { theme } from '../../src/lib/theme/src/theme.svelte'
import { overlays } from '../../src/lib/ui-kit/src/overlays'
import { workspace } from '../../src/lib/workspace/src/api'

providePort('settings.window', settings)
import '../../src/lib/theme-ports'
await import('../../src/lib/theme-looks/src/api')
await import('../../src/lib/theme-looks/src/picker/ThemePicker.svelte')
Element.prototype.scrollIntoView = () => undefined
const ROSE = {
  id: 'file:rose',
  name: 'Rose',
  path: '/themes/rose.css',
  variants: ['light' as const, 'dark' as const],
  css: "[data-theme='light'] { --bg: #fff0f3; }\n[data-theme='dark'] { --bg: #2b1119; }",
  ownAccent: false,
}
const wears = () => [theme.id, theme.scheme, theme.accent]
const KEPT = ['default', 'dark', 'violet']
const card = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((one) => one.textContent.includes(name))!
const named = (label: string) => document.querySelector<HTMLElement>(`[role="dialog"] [aria-label="${label}"]`)!
const field = () => document.querySelector<HTMLInputElement>('[role="dialog"] input')!
function pointAt(element: Element) {
  element.dispatchEvent(new Event('pointermove', { bubbles: true }))
  flushSync()
}
function press(key: string) {
  field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}
function type(text: string) {
  field().value = text
  field().dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
beforeEach(async () => {
  workspace.restored = true
  theme.files = [ROSE]
  theme.select('default')
  theme.setScheme('dark')
  theme.setAccent('violet')
  localStorage.clear()
  pickTheme()
  flushSync()
  await tick()
  flushSync()
})
afterEach(() => {
  picking.close()
  settings.open = false
  store.close()
  flushSync()
})
test('what is only tried is worn, never written down, and given back on Escape', () => {
  pointAt(card('Rose'))
  expect(document.getElementById('orden-user-theme')?.textContent).toContain('#2b1119')
  pointAt(named('Light'))
  pointAt(named('Teal'))
  expect(wears()).toEqual(['file:rose', 'light', 'teal'])
  expect(localStorage).toHaveLength(0)
  expect(overlays.escape()).toBe(true)
  flushSync()
  expect(picking.open).toBe(false)
  expect(wears()).toEqual(KEPT)
})
test('a click keeps the scheme, the accent and the theme', () => {
  for (const one of [named('Light'), named('Teal'), card('Rose')]) {
    pointAt(one)
    one.click()
    flushSync()
  }
  expect(picking.open).toBe(false)
  expect(wears()).toEqual(['file:rose', 'light', 'teal'])
  expect(localStorage.getItem('orden:theme')).toBe('file:rose')
  expect(localStorage.getItem('orden:theme-scheme')).toBe('light')
})
test('the arrows try and Enter keeps, typing tries the first that answers', () => {
  press('ArrowRight')
  expect(theme.id).toBe('contrast')
  type('ros')
  expect(theme.id).toBe('file:rose')
  press('Enter')
  expect(localStorage.getItem('orden:theme')).toBe('file:rose')
})
test('a word no theme answers to is looked for in the store', () => {
  type('dracula')
  press('Enter')
  expect(wears()).toEqual(KEPT)
  expect([settings.open, store.open, store.query]).toEqual([true, true, 'dracula'])
})
