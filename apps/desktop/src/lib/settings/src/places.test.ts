import { describe, expect, test, vi } from 'vitest'
import { registerSettingsPart } from '@orden/contracts'

vi.stubGlobal('localStorage', (await import('../../../../test/disk')).memoryStorage())
const { places } = await import('./places')
const { preferences } = await import('./preferences')
const { sections } = await (await import('./api')).settingsSections()
describe('what the search of Settings and the palette can land on', () => {
  test('are only in sections the window shows, signed out', () => {
    const stop = registerSettingsPart({
      section: 'terminal',
      card: true,
      shown: () => true,
      places: () => [{ label: 'Add host', text: ['SSH'] }],
      load: () => Promise.reject(new Error('not drawn here')),
    })
    const shown = new Set<string>(sections().map((one) => one.id))
    const found = places()
    stop()
    expect(found.map((place) => place.label)).toContain('Sign in')
    expect(found.filter((place) => !shown.has(place.section)).map((place) => place.label)).toEqual([])
    const panes = preferences().map((one) => one.id)
    expect(panes).toContain('editor')
    expect(panes.filter((id) => !shown.has(id))).toEqual([])
  })
})
