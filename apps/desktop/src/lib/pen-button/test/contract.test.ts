import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({ held: new Map<string, string>(), elsewhere: (): unknown => undefined }))
vi.mock('../../platform/src/api', () => ({
  keep: (key: string, value: string) => void world.held.set(key, value),
  storedText: (key: string) => world.held.get(key) ?? null,
  heardElsewhere: (_keys: string[], heard: () => unknown) => (world.elsewhere = heard),
}))
async function started() {
  vi.resetModules()
  return (await import('../src/api')).penButton
}
beforeEach(() => world.held.clear())
describe("what a pen's button does", () => {
  test('is the eraser until somebody says otherwise, and is remembered', async () => {
    const one = await started()
    expect(one.does).toBe('erase')
    for (const does of ['lasso', 'hand', 'none', 'erase']) {
      one.set(does)
      expect((await started()).does).toBe(does)
    }
  })
  test('is the eraser again for a word nobody wrote', async () => {
    world.held.set('orden:pen-button', 'magic')
    expect((await started()).does).toBe('erase')
  })
  test('follows a choice made in another window', async () => {
    const one = await started()
    world.held.set('orden:pen-button', 'lasso')
    world.elsewhere()
    expect(one.does).toBe('lasso')
  })
})
