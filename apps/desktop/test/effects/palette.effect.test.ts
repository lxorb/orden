import { registered } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { modes } from '../../src/lib/modes/src/api'
import { askPalette, loadPalette } from '../../src/lib/palette/src/api'
import '../../src/lib/settings/src/api'
import { theme } from '../../src/lib/theme/src/theme.svelte'
import { overlays } from '../../src/lib/ui-kit/src/overlays'

const { default: Palette } = await loadPalette()
await registered()
Element.prototype.scrollIntoView = () => undefined
let shown: ReturnType<typeof mount>
beforeEach(() => {
  shown = mount(Palette, { target: document.body })
  askPalette()
  flushSync()
})
afterEach(async () => {
  overlays.escape()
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
test('the key for commands puts the mark in front of what is typed, once', () => {
  type('fold')
  for (let press = 0; press < 2; press++) askPalette('commands')
  flushSync()
  expect(field()?.value).toBe('>fold')
})
test('the commands are drawn at once, with no other list before them', () => {
  overlays.escape()
  void unmount(shown)
  document.body.replaceChildren()
  shown = mount(Palette, { target: document.body })
  flushSync()
  const seen = new MutationObserver(() => undefined)
  seen.observe(document.body, { childList: true, subtree: true })
  askPalette('commands')
  flushSync()
  expect(field()?.value).toBe('>')
  expect(rows().length).toBeGreaterThan(100)
  expect(seen.takeRecords().flatMap((one) => [...one.removedNodes])).toEqual([])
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
test('one that is fetched while a theme is tried elsewhere leaves that theme on', () => {
  overlays.escape()
  flushSync()
  const { id, scheme, accent } = theme.kept
  theme.preview('contrast', scheme, accent)
  void unmount(shown)
  shown = mount(Palette, { target: document.body })
  flushSync()
  expect(theme.id).toBe('contrast')
  theme.preview(id, scheme, accent)
})
