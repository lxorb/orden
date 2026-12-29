import { describe, expect, test, vi } from 'vitest'
import { registerCommand } from '@orden/contracts'

const { BY_ID, CATEGORIES, runEntry, SHORTCUTS, shortcuts } = await import('../src/api')
describe('the shortcuts', () => {
  test('each has its own id and a category the list names', () => {
    const ids = SHORTCUTS.map((one) => one.id)
    expect(new Set(ids).size).toBe(ids.length)
    const named = new Set(CATEGORIES.map((one) => one.id))
    expect(SHORTCUTS.filter((one) => !named.has(one.category)).map((one) => one.id)).toEqual([])
    expect(BY_ID.get('app.close')?.key).toBe('Mod-w')
  })
  test('run a feature through the command it registered', async () => {
    const ran: string[] = []
    const unregister = registerCommand('app.scratchpad', () => Promise.resolve(() => void ran.push('scratchpad')))
    const context = { palette: () => undefined, fullscreen: () => undefined }
    expect(runEntry('app.scratchpad', context)).toBe(true)
    await vi.waitFor(() => expect(ran).toEqual(['scratchpad']))
    unregister()
  })
  test('say the key a shortcut is bound to', () => {
    expect(shortcuts.keyFor('app.close')).toBe('Mod-w')
  })
})
