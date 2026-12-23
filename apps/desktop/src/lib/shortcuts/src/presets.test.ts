import { beforeAll, describe, expect, test, vi } from 'vitest'
import { defaultKeyFor } from '@orden/editor'
import { parseCombination, type Platform, sameCombination } from '../../ui-kit/src/keys'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
let registry: typeof import('./registry')
let presets: typeof import('./presets')
let names: typeof import('./preset-ids')
beforeAll(async () => {
  registry = await import('./registry')
  presets = await import('./presets')
  names = await import('./preset-ids')
}, 240_000)
const PLATFORMS: Platform[] = ['mac', 'win', 'linux']
function keyUnder(keys: Record<string, string | null>, id: string, platform: Platform) {
  const chosen = keys[id]
  if (chosen !== undefined) return chosen
  const entry = registry.BY_ID.get(id)
  return entry ? defaultKeyFor(entry, platform) : null
}
describe('every keyboard there is', () => {
  test('is every name the launch knows, once and in the same order', () => {
    const ids = presets.PRESETS.map((one) => one.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual([...names.PRESET_IDS])
  })
  test('leaves the default map alone, which is what Default means', () => {
    expect(presets.presetById('default')?.keys).toEqual({})
  })
})
describe.each(['notion', 'obsidian', 'vscode'])('the %s keyboard', (id) => {
  const keysOf = () => presets.presetById(id)?.keys ?? {}
  test('names only shortcuts the app has, and none that cannot be changed', () => {
    const wrong = Object.keys(keysOf()).filter((one) => (registry.BY_ID.get(one)?.scope ?? 'fixed') === 'fixed')
    expect(wrong).toEqual([])
  })
  test('writes every key the way the app writes them', () => {
    const wrong: string[] = []
    for (const [one, key] of Object.entries(keysOf())) {
      if (key === null) continue
      const combination = parseCombination(key, 'win')
      if (!combination) wrong.push(`${one}: ${key} is not a combination`)
      else if (!combination.ctrl && !combination.meta && !combination.alt && combination.key.length === 1) {
        wrong.push(`${one}: ${key} would fire while typing`)
      }
    }
    expect(wrong).toEqual([])
  })
})
describe.each(['default', 'notion', 'obsidian', 'vscode'])('the %s keyboard', (id) => {
  test.each(PLATFORMS)('leaves the plane and the file list their own keys (%s)', (platform) => {
    const keys = presets.presetById(id)?.keys ?? {}
    const clashes: string[] = []
    const surfaces = registry.SHORTCUTS.filter(
      (one) =>
        one.contextual &&
        one.scope === 'panel' &&
        !one.id.startsWith('web.') &&
        !one.id.startsWith('ai.') &&
        !one.id.startsWith('tasks.') &&
        !one.id.startsWith('explorer.') &&
        !one.id.startsWith('pass.'),
    )
    const app = registry.SHORTCUTS.filter((one) => !one.contextual && one.scope === 'app')
    const shared = new Set([
      'canvas.duplicate app.deselect-tab',
      ...(platform === 'mac'
        ? [
            'canvas.zoom.in app.zoom-in',
            'canvas.zoom.out app.zoom-out',
            'canvas.zoom.actual app.zoom-reset',
            'pages.zoom.in app.zoom-in',
            'pages.zoom.out app.zoom-out',
          ]
        : []),
    ])
    for (const entry of surfaces) {
      const key = keyUnder(keys, entry.id, platform)
      if (!key) continue
      for (const other of app) {
        const held = keyUnder(keys, other.id, platform)
        if (shared.has(`${entry.id} ${other.id}`)) continue
        if (held && sameCombination(held, key, platform)) {
          clashes.push(`${entry.id} and ${other.id} are both on ${key}`)
        }
      }
    }
    expect(clashes).toEqual([])
  })
})
describe('a name written down or carried by the account', () => {
  test('is taken when this version has it, no opinion when there is none, and Custom when it is unknown', () => {
    expect(names.knownPreset('obsidian')).toBe('obsidian')
    expect(names.knownPreset('custom')).toBe('custom')
    for (const none of [undefined, '', 7]) expect(names.knownPreset(none)).toBeNull()
    expect(names.knownPreset('emacs')).toBe('custom')
    expect(names.knownPreset('vim')).toBe('default')
  })
})
