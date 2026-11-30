import { describe, expect, test, vi } from 'vitest'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
})
vi.stubGlobal('navigator', {
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
  language: 'en',
})
vi.mock('../src/lib/platform/src/tauri', async (actual) => ({
  ...(await actual<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  invoke: () => Promise.reject(new Error('no crate')),
}))
held.set('orden:terminal-keys', JSON.stringify({ 'app.scratchpad': 'app', 'space.switcher': 'shell' }))
const { defaultKeyFor } = await import('@orden/editor')
const { portOf, settingsPartsIn } = await import('@orden/contracts')
const { preferences } = await import('../src/lib/settings/src/preferences')
const { shells, terminalKeys } = await import('../src/lib/terminal/src/api')
const { SHORTCUTS, shortcuts } = await import('../src/lib/shortcuts/src/api')
const { bothOf } = await import('../src/lib/terminal/src/both')
const { parseCombination } = await import('../src/lib/ui-kit/src/api')
await import('../src/lib/web-tab/src/api')
await import('../src/lib/terminal-ports')
await (await import('@orden/contracts')).registered()
const { bothRows, keyOwner } = await terminalKeys()
type Platform = import('../src/lib/ui-kit/src/api').Platform
const fields = () =>
  preferences()
    .find((pane) => pane.id === 'terminal')
    ?.groups.flatMap((group) => group.fields) ?? []
const rowOf = (keys: string) => bothRows().find((row) => row.keys === keys)
function bothByDefault(platform: Platform): string[] {
  return SHORTCUTS.filter((one) => one.scope === 'app' && one.run).flatMap((one) => {
    const keys = parseCombination(defaultKeyFor(one, platform) ?? '', platform)
    return keys && bothOf(one.id, keys, platform) ? [one.id] : []
  })
}
describe('Settings, Terminal', () => {
  test('has no Warn before quitting, and no row of its own for each key that is both', () => {
    const labels = fields().map((one) => one.label)
    expect(labels).toEqual(
      expect.arrayContaining(['Shell', 'Text size', 'Colours follow the theme', 'Restore history']),
    )
    expect(labels).not.toContain('Warn before quitting')
    expect(labels.filter((one) => one.endsWith(' in a terminal'))).toEqual([])
    expect(settingsPartsIn('terminal').map((one) => one.title)).not.toContain('Keys that are both')
  })
  test('each say in one sentence what they do', () => {
    const all = preferences().flatMap((pane) => pane.groups.flatMap((group) => group.fields))
    for (const label of ['Memory saver', 'Hidden tabs', 'Shell']) expect(all.map((one) => one.label)).toContain(label)
    for (const one of all) {
      if (!one.hint) continue
      expect(one.hint.replace(/\d\.(\d)?/g, ''), one.label).toMatch(/^[^.]*\.$/)
      expect(one.hint.length, one.label).toBeLessThan(110)
    }
  })
})
describe('the keys that are both, found from the shortcuts as they are', () => {
  test('list every command whose key a terminal reads, with who has it at first', () => {
    expect(rowOf('Ctrl+T')).toMatchObject({ label: 'New tab', initial: 'shell', says: 'swaps two letters' })
    expect(rowOf('Ctrl+W')).toMatchObject({ label: 'Close note', initial: 'shell' })
    expect(rowOf('Ctrl+R')).toMatchObject({ label: 'Reload Orden', initial: 'shell' })
    expect(rowOf('Ctrl+F')).toMatchObject({ label: 'Find', initial: 'app' })
    expect(rowOf('F6, Shift+F6')).toMatchObject({ label: 'Next section, Previous section', initial: 'app' })
    const panes = bothRows().find((row) => row.ids.includes('pane.focus-left'))
    expect(panes?.ids).toEqual(['pane.focus-left', 'pane.focus-down', 'pane.focus-up', 'pane.focus-right'])
    expect(panes?.initial).toBe('shell')
    const notes = bothRows().find((row) => row.ids.includes('app.note-ninth'))
    expect(notes).toMatchObject({ keys: 'Alt+1 … Alt+0', label: 'Note 1 to Last note', initial: 'app' })
    const keys = bothRows().map((row) => row.keys)
    for (const never of ['Ctrl+Shift+T', 'Ctrl+Tab', 'Ctrl+,', 'Ctrl+Alt+N', 'Ctrl+Shift+W'])
      expect(keys).not.toContain(never)
  })
  test('say where Orden still has a command the terminal was given', () => {
    expect(rowOf('Ctrl+Space')?.still).toBe('Ctrl+Shift+Space')
    expect(rowOf('Ctrl+N')?.still).toBe('Ctrl+Shift+X')
  })
  test('carry the answers kept before, and take the default for the rest', () => {
    expect(keyOwner('app.scratchpad')).toBe('app')
    expect(keyOwner('space.switcher')).toBe('shell')
    expect(keyOwner('app.new-kind')).toBe('shell')
    expect(keyOwner('app.settings')).toBe(null)
  })
  test('follow a key the reader put on a command, and drop the one it left', () => {
    shortcuts.set('app.random-note', 'Alt-t')
    shortcuts.set('app.reading', 'Mod-Shift-c')
    shortcuts.set('app.print', 'Mod-c')
    try {
      expect(rowOf('Alt+T')).toMatchObject({
        label: 'Random note',
        mine: true,
        initial: 'shell',
        says: 'swaps two words',
      })
      expect(rowOf('Ctrl+Shift+C')).toMatchObject({ label: 'Reading', initial: 'shell', says: 'copies the selection' })
      expect(rowOf('Ctrl+C')).toMatchObject({ label: 'Print', locked: true })
      expect(rowOf('Ctrl+E')).toBeUndefined()
      expect(rowOf('Ctrl+P')).toBeUndefined()
    } finally {
      for (const id of ['app.random-note', 'app.reading', 'app.print']) shortcuts.reset(id)
    }
    expect(rowOf('Ctrl+E')).toMatchObject({ label: 'Reading' })
  })
  test('answer the Conflicts in Settings, Shortcuts through the port, and go back to the defaults', async () => {
    const port = portOf('terminal.keys')
    if (!port.ok) throw new Error('no port')
    const keys = await port.value.keys()
    expect(keys.owner('app.scratchpad')).toBe('app')
    const row = keys.rows().find((one) => one.ids.includes('app.scratchpad'))
    if (!row) throw new Error('no Ctrl+N row')
    expect(keys.wayOf(row)).toBe('app')
    keys.give(row, 'shell')
    expect(keys.owner('app.scratchpad')).toBe('shell')
    keys.give(row, null)
    expect(keys.wayOf(row)).toBe('shell')
    expect(shells.ways['app.scratchpad']).toBeUndefined()
    keys.setAsksFirst(false)
    expect(keys.asksFirst()).toBe(false)
    keys.setAsksFirst(true)
    shells.forgetWays()
    expect(JSON.parse(held.get('orden:terminal-keys') ?? 'null')).toEqual({})
  })
})
describe('the keys that are both by default', () => {
  test('on Linux and Windows are the Ctrl, Alt and function keys of the app', () => {
    for (const platform of ['linux', 'win'] as const) {
      const found = bothByDefault(platform)
      for (const id of ['app.new-kind', 'app.close', 'app.scratchpad', 'app.reload', 'space.switcher', 'app.back'])
        expect(found, `${platform} ${id}`).toContain(id)
      for (const id of ['app.reopen', 'app.next-note', 'app.settings', 'app.close-window', 'app.new'])
        expect(found, `${platform} ${id}`).not.toContain(id)
    }
  })
  test('on a Mac are only Ctrl and function keys, since Cmd is the app’s', () => {
    const found = bothByDefault('mac')
    expect(found).toEqual(expect.arrayContaining(['app.back', 'app.forward', 'app.region-next', 'app.region-previous']))
    for (const id of ['app.new-kind', 'app.close', 'app.scratchpad', 'app.reload', 'app.next-note'])
      expect(found).not.toContain(id)
  })
})
