import { describe, expect, test, vi } from 'vitest'

vi.stubGlobal('localStorage', (await import('../../../../test/disk')).memoryStorage())
const { settings } = await import('./window.svelte')
const { workspace } = await import('../../workspace/src/api')
describe('the settings window', () => {
  test('comes back without the trouble it said the last time', () => {
    vi.spyOn(workspace, 'settingsTab', 'get').mockReturnValue({} as NonNullable<typeof workspace.settingsTab>)
    vi.spyOn(workspace, 'openSettings').mockImplementation(() => undefined)
    settings.error = 'that did not work'
    settings.show()
    expect(settings.error).toBeNull()
  })
})
describe('on a phone', () => {
  test('Settings is a page pushed over the app, never a tab, and Back closes it one page at a time', async () => {
    const { viewport } = await import('../../ui-kit/src/api')
    const opened = vi.spyOn(workspace, 'openSettings').mockImplementation(() => undefined)
    vi.spyOn(workspace, 'settingsTab', 'get').mockReturnValue(null)
    opened.mockClear()
    viewport.device = 'phone'
    try {
      settings.open = true
      expect(settings.paged).toEqual({ section: null, search: false })
      expect(settings.open).toBe(true)
      settings.page('editor')
      expect([settings.paged, settings.section, settings.listing]).toEqual([
        { section: 'editor', search: false },
        'editor',
        false,
      ])
      settings.back()
      expect(settings.paged).toEqual({ section: null, search: false })
      settings.seek()
      settings.page('sync')
      expect(settings.paged).toEqual({ section: 'sync', search: true })
      settings.back()
      expect(settings.paged).toEqual({ section: null, search: true })
      settings.back()
      expect(settings.paged).toEqual({ section: null, search: false })
      settings.back()
      expect(settings.paged).toBeNull()
      settings.show('trash')
      expect(settings.paged).toEqual({ section: 'trash', search: false })
      settings.show('agents')
      expect(settings.paged).toEqual({ section: 'ai', search: false })
      settings.open = false
      settings.show()
      expect(settings.paged).toEqual({ section: null, search: false })
      expect(opened).not.toHaveBeenCalled()
    } finally {
      settings.paged = null
      viewport.device = 'desktop'
    }
    settings.show('trash')
    expect(opened).toHaveBeenCalled()
    expect(settings.paged).toBeNull()
  })
})
