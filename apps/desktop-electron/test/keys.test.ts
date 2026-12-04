import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const register = vi.fn((_accelerator: string, _pressed: () => void) => true)
const unregister = vi.fn()
vi.mock('electron', () => ({ globalShortcut: { register, unregister } }))
const { electronAccelerator, Hotkeys } = await import('../src/hotkeys')
const { dictionaries } = await import('../src/spelling')
const LAYOUT = readFileSync(
  join(import.meta.dirname, '..', '..', 'desktop', 'src-tauri', 'src', 'hotkeys', 'layout.rs'),
  'utf8',
)
describe('a hotkey', () => {
  it('is written the way Electron reads it', () => {
    expect(electronAccelerator('Control+Alt+Space')).toBe('Control+Alt+Space')
    expect(electronAccelerator('Control+Alt+KeyF')).toBe('Control+Alt+F')
    expect(electronAccelerator('Super+Shift+Digit1')).toBe('Super+Shift+1')
    expect(electronAccelerator('Alt+BracketLeft')).toBe('Alt+[')
    expect(electronAccelerator('F9')).toBe('F9')
  })
  it('has a name for every key the layout can place', () => {
    const keys = [...LAYOUT.matchAll(/^ {4}\("(\w+)", 0x/gm)].map(([, key = '']) => key)
    expect(keys.length).toBe(47)
    for (const key of keys) expect(electronAccelerator(key)).toMatch(/^.$/)
  })
  it('is heard under the name it was asked by, and let go by it', () => {
    const pressed = vi.fn()
    const keys = new Hotkeys(pressed)
    expect(keys.hold('Control+Alt+KeyK', true)).toBe(true)
    register.mock.calls[0]?.[1]()
    expect(pressed).toHaveBeenCalledWith('Control+Alt+KeyK')
    keys.hold('Control+Alt+KeyK', false)
    expect(unregister).toHaveBeenCalledWith('Control+Alt+K')
  })
})
describe('a dictionary', () => {
  const available = ['da', 'de', 'de-DE', 'en-GB', 'en-US', 'nb']
  it('is the one of the language and its region, or of the language alone', () => {
    expect(dictionaries(['de-DE', 'da-DK', 'nb-NO'], available)).toEqual(['de-DE', 'da', 'nb'])
  })
  it('that does not exist is left out, and one is named once', () => {
    expect(dictionaries(['ja-JP', 'C', 'en-us', 'en-US'], available)).toEqual(['en-US'])
  })
})
