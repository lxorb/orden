import { describe, expect, test, vi } from 'vitest'
import { memoryStorage } from './storage'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
vi.stubGlobal('navigator', {
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
  language: 'en',
})
const { shortcuts } = await import('../src/lib/shortcuts/src/api')
const { doubles } = await import('../src/lib/settings/src/doubles')
describe('the Conflicts in Settings, Shortcuts', () => {
  test('list no two commands on one key with the keys as they come', () => {
    expect(doubles()).toEqual([])
  })
  test('list two commands put on one key, once, and drop them when one moves', () => {
    shortcuts.set('app.random-note', 'Mod-e')
    try {
      expect(doubles()).toEqual([{ key: 'Mod-e', ids: ['app.random-note', 'app.reading'] }])
      shortcuts.set('app.reading', 'Mod-Alt-F7')
      expect(doubles()).toEqual([])
    } finally {
      shortcuts.reset('app.random-note')
      shortcuts.reset('app.reading')
    }
  })
  test('leave out a fixed key and a command that is not offered here', () => {
    shortcuts.set('app.random-note', null)
    expect(doubles().flatMap((one) => one.ids)).not.toContain('app.random-note')
    shortcuts.reset('app.random-note')
  })
})
