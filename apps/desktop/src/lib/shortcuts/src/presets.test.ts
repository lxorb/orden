import { describe, expect, test, vi } from 'vitest'
import { APP_KEY, isKey, keysIn } from '@orden/contracts'
import { defaultKeyFor } from '@orden/editor'
import { writeTap } from '../../double-tap/src/api'
import { parseCombination, type Platform, sameCombination } from '../../ui-kit/src/keys'

vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
const { BY_ID, SHORTCUTS } = await import('./registry')
const { keyboardOf, keysOf, presetKeys, PRESETS } = await import('./presets')
const PLATFORMS: Platform[] = ['mac', 'win', 'linux']
const PLACES = ['tree', 'list', 'canvas', 'pages', 'tabs', 'chat', 'terminal', 'field', 'palette']
describe.each(PRESETS)('the $id keyboard', ({ keys = {} }) => {
  test('names only shortcuts that can be changed, in keys that do not fire while typing', () => {
    for (const [one, key] of Object.entries(keys)) {
      expect(BY_ID.get(one)?.scope ?? 'fixed', one).not.toBe('fixed')
      if (key === null) continue
      const pressed = parseCombination(key, 'win')
      expect([pressed?.ctrl, pressed?.alt], `${one} on ${key}`).toContain(true)
    }
  })
  test.each(PLATFORMS)('leaves the plane and the file list their own keys (%s)', (platform) => {
    const keyUnder = (one: (typeof SHORTCUTS)[number]) =>
      keys[one.id] ?? (one.id in keys ? null : defaultKeyFor(one, platform))
    const shared = new Set(['canvas.duplicate app.deselect-tab'])
    if (platform === 'mac')
      for (const way of ['zoom.in app.zoom-in', 'zoom.out app.zoom-out', 'zoom.actual app.zoom-reset'])
        for (const plane of ['canvas', 'pages']) shared.add(`${plane}.${way}`)
    const app = SHORTCUTS.filter((one) => one.scope === 'app')
    const clashes = SHORTCUTS.filter(
      (one) => one.scope === 'panel' && PLACES.includes(one.id.split('.')[0] ?? ''),
    ).flatMap((entry) => {
      const key = keyUnder(entry)
      return app.flatMap((other) => {
        const held = keyUnder(other)
        const clash = key && held && sameCombination(held, key, platform) && !shared.has(`${entry.id} ${other.id}`)
        return clash ? [`${entry.id} and ${other.id} on ${key}`] : []
      })
    })
    expect(clashes).toEqual([])
  })
})
describe.each(PRESETS)('one’s own keys on top of $id', ({ id: set }) => {
  const [cleared] = Object.keys(presetKeys(set, 'win'))
  const own = { ...(cleared && { [cleared]: APP_KEY }), 'format.bold': 'Mod-Alt-F9', 'format.italic': null }
  test.each(PLATFORMS)('are all that is read, sent from %s by this version or as a whole by an older one', (from) => {
    const shortcuts = keysOf({ set, own }, from)
    for (const here of PLATFORMS) {
      expect(keyboardOf({ preset: 'custom', shortcuts }, here), here).toEqual({ set, own })
      expect(keyboardOf({ preset: `custom-${set}`, shortcuts, ownShortcuts: own }, here), here).toEqual({ set, own })
    }
  })
  test('are none where only the set is named, whatever keys stand beside the name', () => {
    expect(keyboardOf({ preset: set, shortcuts: own, ownShortcuts: own }, 'win')).toEqual({ set, own: {} })
  })
})
test('an account holds a key of one’s own for every shortcut, and every key the app has by itself', () => {
  for (const platform of PLATFORMS) {
    const own = Object.fromEntries(SHORTCUTS.map((one) => [one.id, defaultKeyFor(one, platform)]))
    expect(keysIn(own), platform).toEqual(own)
    for (const { id } of PRESETS) expect(keysIn(presetKeys(id, platform)), id).toEqual(presetKeys(id, platform))
    for (const key of ['Shift', 'Control', 'Alt', 'Meta'] as const) expect(isKey(writeTap(key, platform))).toBe(true)
  }
})
test('keys with no name, or one this version has never heard of, stand on their own', () => {
  const own = { 'app.print': null, 'format.clear': null, 'format.bold': 'Mod-Alt-F9' }
  for (const preset of [undefined, '', 7, 'custom', 'emacs', 'custom-emacs', 'toString'])
    expect(keyboardOf({ preset, shortcuts: own }, 'win'), String(preset)).toEqual({ set: 'default', own })
  expect(keyboardOf({ preset: 'vim' }, 'win')).toEqual({ set: 'default', own: {} })
})
