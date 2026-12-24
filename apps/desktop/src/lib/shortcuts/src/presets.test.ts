import { describe, expect, test, vi } from 'vitest'
import { defaultKeyFor } from '@orden/editor'
import { parseCombination, type Platform, sameCombination } from '../../ui-kit/src/keys'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
const { BY_ID, SHORTCUTS } = await import('./registry')
const { PRESETS } = await import('./presets')
const { knownPreset } = await import('./preset-ids')
const PLATFORMS: Platform[] = ['mac', 'win', 'linux']
const PLACES = ['tree', 'list', 'canvas', 'pages', 'tabs', 'chat', 'terminal', 'field', 'palette']
describe.each(PRESETS)('the $id keyboard', ({ id, keys }) => {
  test('is known by its name, and names only shortcuts that can be changed, in keys that do not fire while typing', () => {
    expect(knownPreset(id)).toBe(id)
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
test('a name is no opinion when there is none, and Custom when it is unknown', () => {
  expect([undefined, '', 7, 'custom', 'emacs', 'vim', 'toString'].map(knownPreset)).toEqual([
    ...[null, null, null],
    ...['custom', 'custom', 'default', 'custom'],
  ])
})
