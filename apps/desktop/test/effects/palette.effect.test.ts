import { registered } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { modes } from '../../src/lib/modes/src/api'
import { loadPalette } from '../../src/lib/palette/src/api'
import '../../src/lib/settings/src/api'
import { theme } from '../../src/lib/theme/src/theme.svelte'
import { overlays } from '../../src/lib/ui-kit/src/overlays'

const { default: Palette } = await loadPalette()
await registered()
Element.prototype.scrollIntoView = () => undefined
let shown: { showCommands(): Promise<void> }
beforeEach(() => {
  shown = mount(Palette, { target: document.body, props: { open: true } }) as unknown as typeof shown
  flushSync()
})
afterEach(async () => {
  await unmount(shown)
  document.body.replaceChildren()
})
const field = () => document.querySelector('input')
const rows = () => [...document.querySelectorAll('[role="option"]')]
const first = (part = '.orden-row-label') => rows()[0]?.querySelector(part)
function type(text: string) {
  field()!.value = text
  field()!.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
test('finds commands and settings by their names, with no mark in front', () => {
  type('reopen closed')
  expect(first()?.textContent).toBe('Reopen closed tab')
  type('check spelling')
  expect(first()?.textContent).toBe('Check spelling')
  expect(first('.where')?.textContent).toBe('Editor')
})
test('the key for commands puts the mark in front of what is typed, once', async () => {
  type('fold')
  for (let press = 0; press < 2; press++) await shown.showCommands()
  flushSync()
  expect(field()?.value).toBe('>fold')
  overlays.escape()
  flushSync()
  await shown.showCommands()
  flushSync()
  expect(field()?.value).toBe('>')
})
test('flips a switch where it stands and stays up', () => {
  const before = modes.closeBrackets
  type('close brackets')
  field()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  flushSync()
  expect(modes.closeBrackets).toBe(!before)
  expect(first('.orden-switch')?.classList.contains('on')).toBe(!before)
  modes.set('closeBrackets', before)
})
test('a mode tried with the arrows on it is taken off on the way out', () => {
  const was = theme.scheme
  const other = was === 'dark' ? 'light' : 'dark'
  type(`mode ${other}`)
  expect(theme.scheme).toBe(other)
  overlays.escape()
  flushSync()
  expect(theme.scheme).toBe(was)
})
test('one that is fetched while a theme is tried elsewhere leaves that theme on', async () => {
  await unmount(shown)
  const { id, scheme, accent } = theme.kept
  theme.preview('contrast', scheme, accent)
  shown = mount(Palette, { target: document.body, props: { open: false } }) as unknown as typeof shown
  flushSync()
  expect(theme.id).toBe('contrast')
  theme.preview(id, scheme, accent)
})
