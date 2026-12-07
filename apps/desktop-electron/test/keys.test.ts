import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const register = vi.fn((_accelerator: string, _pressed: () => void) => true)
const unregister = vi.fn()
vi.mock('electron', () => ({ globalShortcut: { register, unregister } }))
const { electronAccelerator, Hotkeys } = await import('../src/hotkeys')
const { againIn, dictionaries, fetchedAgain } = await import('../src/spelling')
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
  it('that could not be fetched is fetched again, soon while the network may be back, rarely after five minutes', () => {
    const session = Object.assign(new EventEmitter(), {
      languages: ['en-US', 'de-DE'],
      getSpellCheckerLanguages() {
        return this.languages
      },
      setSpellCheckerLanguages: vi.fn(function (this: { languages: string[] }, languages: string[]) {
        this.languages = languages
      }),
    })
    const waits: [() => void, number][] = []
    fetchedAgain(session as never, (again, ms) => waits.push([again, ms]))
    session.emit('spellcheck-dictionary-download-failure', {}, 'en-US')
    session.emit('spellcheck-dictionary-download-failure', {}, 'de-DE')
    expect(waits.map(([, ms]) => ms)).toEqual([5000])
    waits[0]?.[0]()
    expect(session.setSpellCheckerLanguages.mock.calls).toEqual([[[]], [['en-US', 'de-DE']]])
    session.emit('spellcheck-dictionary-download-failure', {}, 'en-US')
    waits[1]?.[0]()
    session.emit('spellcheck-dictionary-download-failure', {}, 'en-US')
    expect(waits.map(([, ms]) => ms)).toEqual([5000, 15000, 15000])
    session.emit('spellcheck-dictionary-download-success', {}, 'en-US')
    waits[2]?.[0]()
    session.emit('spellcheck-dictionary-download-failure', {}, 'de-DE')
    expect(waits.map(([, ms]) => ms)).toEqual([5000, 15000, 15000, 5000])
    expect([20, 21, 99].map(againIn)).toEqual([15000, 300000, 300000])
  })
})
