import { describe, expect, test, vi } from 'vitest'
import { sameCombination } from '../../ui-kit/src/api'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const { BY_ID, SHORTCUTS, shortcuts } = await import('./api')
const ELSEWHERE = ['win', 'linux'] as const
const ID = 'app.duplicate-tab'
const onPlatform = (platform: string) => {
  const one = Object.create(shortcuts) as typeof shortcuts
  Object.defineProperty(one, 'platform', { value: platform })
  return one
}
const press = (key: string, held: Partial<Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>>) =>
  ({ key, code: 'KeyD', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held }) as KeyboardEvent

describe('the key that duplicates the tab', () => {
  test('is an app row on Alt+Shift+D on Windows and Linux', () => {
    const entry = BY_ID.get(ID)
    expect(entry?.scope).toBe('app')
    expect(entry?.label()).toBe('Duplicate tab')
    for (const platform of ELSEWHERE) {
      expect(onPlatform(platform).keyFor(ID), platform).toBe('Alt-Shift-d')
      expect(onPlatform(platform).hint(ID), platform).toBe('Alt+Shift+D')
    }
  })
  test('is none on a Mac, where Option and Shift with D type a letter', () => {
    const mac = onPlatform('mac')
    expect(mac.keyFor(ID)).toBeNull()
    expect(mac.hint(ID)).toBeUndefined()
    expect(mac.pressed(ID, press('Î', { altKey: true, shiftKey: true }))).toBe(false)
  })
  test('answers Alt+Shift+D and nothing near it', () => {
    for (const platform of ELSEWHERE) {
      const one = onPlatform(platform)
      expect(one.pressed(ID, press('D', { altKey: true, shiftKey: true })), platform).toBe(true)
      expect(one.pressed(ID, press('d', { altKey: true })), platform).toBe(false)
      expect(one.pressed(ID, press('D', { shiftKey: true })), platform).toBe(false)
      expect(one.pressed(ID, press('D', { ctrlKey: true, altKey: true, shiftKey: true })), platform).toBe(false)
    }
  })
  test('shares its key with no other row and no system key', () => {
    for (const platform of ELSEWHERE) {
      const one = onPlatform(platform)
      const key = one.keyFor(ID) ?? ''
      const others = SHORTCUTS.filter((row) => {
        const held = row.id === ID ? null : one.keyFor(row.id)
        return !!held && sameCombination(held, key, platform)
      }).map((row) => row.id)
      expect(others, platform).toEqual([])
      expect(one.conflicts(ID, key), platform).toEqual([])
      expect(one.warning(key), platform).toBeNull()
    }
  })
})
