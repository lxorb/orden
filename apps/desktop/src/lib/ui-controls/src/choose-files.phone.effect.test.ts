import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../platform/src/tauri')>()),
  isMobile: true,
}))
const { chooseFiles } = await import('./choose-files')
let clicks: HTMLInputElement[] = []
beforeEach(() => {
  clicks = []
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    clicks.push(this)
  })
})
afterEach(() => {
  for (const one of clicks) one.dispatchEvent(new Event('cancel'))
  vi.restoreAllMocks()
})
test('on a phone the chooser is asked for types, not endings the phone cannot match', async () => {
  const asked = chooseFiles({ accept: '.json,application/json' })
  expect(clicks[0]?.accept).toBe('application/json')
  clicks[0]?.dispatchEvent(new Event('cancel'))
  await asked
})
test('on a phone an ending with no known type leaves the chooser open to every file', async () => {
  const asked = chooseFiles({ accept: '.fit' })
  expect(clicks[0]?.hasAttribute('accept')).toBe(false)
  clicks[0]?.dispatchEvent(new Event('cancel'))
  await asked
})
