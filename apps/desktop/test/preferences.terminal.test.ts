import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { memoryStorage } from './storage'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', language: 'en' })
vi.mock('../src/lib/platform/src/tauri', async (actual) => ({
  ...(await actual<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  invoke: () => Promise.reject(new Error('no crate')),
}))
const KEPT = JSON.stringify({ 'app.scratchpad': 'app', 'space.switcher': 'shell' })
held.set('orden:terminal-keys', KEPT)
const { portOf } = await import('@orden/contracts')
const { shells, terminalKeys } = await import('../src/lib/terminal/src/api')
const { shortcuts } = await import('../src/lib/shortcuts/src/api')
await import('../src/lib/web-tab/src/api')
await import('../src/lib/terminal-ports')
await (await import('@orden/contracts')).registered()
const { bothRows, terminalKeys: keys } = await terminalKeys()
const rowOf = (pressed: string) => bothRows().find((row) => row.keys === pressed)
const wayOf = (id: string) => {
  const row = bothRows().find((one) => one.ids.includes(id))
  return row ? keys.wayOf(row) : null
}
beforeEach(() => {
  shells.forgetWays()
  shells.setWay('app.scratchpad', 'app')
  shells.setWay('space.switcher', 'shell')
})
test('every command whose key a terminal reads is listed once, with who has it at first', () => {
  expect(rowOf('Ctrl+T')).toMatchObject({ label: 'New tab', initial: 'shell', says: 'swaps two letters' })
  expect(rowOf('Ctrl+F')).toMatchObject({ label: 'Find', initial: 'app' })
  expect(rowOf('F6, Shift+F6')).toMatchObject({ label: 'Next section, Previous section', initial: 'app' })
  expect(rowOf('Alt+1 … Alt+0')).toMatchObject({ label: 'Note 1 to Last note', initial: 'app' })
  const panes = bothRows().find((row) => row.ids.includes('pane.focus-left'))
  expect(panes?.ids).toEqual(['pane.focus-left', 'pane.focus-down', 'pane.focus-up', 'pane.focus-right'])
  for (const never of ['Ctrl+Shift+T', 'Ctrl+Tab', 'Ctrl+,', 'Ctrl+Alt+N', 'Ctrl+Shift+W'])
    expect(rowOf(never), never).toBeUndefined()
})
test('the list follows the keys the reader chose', () => {
  const chosen = { 'app.random-note': 'Alt-t', 'app.reading': 'Mod-Shift-c', 'app.print': 'Mod-c' }
  onTestFinished(() => Object.keys(chosen).forEach((id) => shortcuts.reset(id)))
  expect(rowOf('Ctrl+E')).toMatchObject({ label: 'Reading' })
  for (const [id, key] of Object.entries(chosen)) shortcuts.set(id, key)
  expect(rowOf('Alt+T')).toMatchObject({ label: 'Random note', initial: 'shell' })
  expect(rowOf('Ctrl+Shift+C')).toMatchObject({ label: 'Reading', says: 'copies the selection' })
  expect(rowOf('Ctrl+C')).toMatchObject({ label: 'Print', locked: true })
  expect([rowOf('Ctrl+E'), rowOf('Ctrl+P')]).toEqual([undefined, undefined])
})
test('the answers kept hold, the rest take the default, and Settings changes them through the port', async () => {
  const ways = ['app.scratchpad', 'space.switcher', 'app.new-kind', 'app.settings'].map(wayOf)
  expect(ways).toEqual(['app', 'shell', 'shell', null])
  const port = portOf('terminal.keys')
  if (!port.ok) throw new Error('no port')
  const settings = await port.value.keys()
  const row = settings.rows().find((one) => one.ids.includes('app.scratchpad'))
  if (!row) throw new Error('no row')
  settings.give(row, 'shell')
  expect(wayOf('app.scratchpad')).toBe('shell')
  settings.give(row, null)
  expect([settings.wayOf(row), shells.ways['app.scratchpad']]).toEqual(['shell', undefined])
  shells.forgetWays()
  expect(JSON.parse(held.get('orden:terminal-keys') ?? 'null')).toEqual({})
})
