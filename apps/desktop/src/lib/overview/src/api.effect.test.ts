import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const imported = vi.hoisted(() => ({ overview: false, read: 0 }))
vi.mock('./faces.svelte', () => ({
  faces: {
    read: () => {
      imported.read++
      return Promise.resolve()
    },
  },
}))
beforeEach(() => {
  vi.resetModules()
  vi.doMock('./Overview.svelte', () => {
    imported.overview = true
    return { default: {} }
  })
  imported.overview = false
  imported.read = 0
})
afterEach(() => {
  vi.unstubAllGlobals()
})
test('once the app is idle after launch the overview is loaded, so its first opening imports nothing', async () => {
  const asked: (() => void)[] = []
  vi.stubGlobal('requestIdleCallback', (work: () => void) => asked.push(work))
  const { wakeFaces } = await import('./api')
  await wakeFaces()
  expect(imported.overview).toBe(false)
  expect(asked).toHaveLength(1)
  asked[0]?.()
  await vi.waitFor(() => expect(imported.overview).toBe(true))
})
test('a lone Alt let go, the start of opening it, reads the overview’s pictures at once', async () => {
  vi.stubGlobal('requestIdleCallback', () => undefined)
  const { wakeFaces } = await import('./api')
  await wakeFaces()
  dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }))
  expect(imported.read).toBe(0)
  dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }))
  await vi.waitFor(() => expect(imported.read).toBeGreaterThan(0))
})
