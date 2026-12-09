import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({ held: new Map<string, string>(), elsewhere: new Map<string, () => unknown>() }))
vi.mock('../../platform/src/api', () => ({
  keep: (key: string, value: string) => void world.held.set(key, value),
  storedText: (key: string) => world.held.get(key) ?? null,
  heardElsewhere: ([key]: [string], heard: () => unknown) => void world.elsewhere.set(key, heard),
}))
async function started() {
  return (await fresh()).penButton
}
function fresh() {
  vi.resetModules()
  return import('../src/api')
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
    world.elsewhere.get('orden:pen-button')?.()
    expect(one.does).toBe('lasso')
  })
})
test('the middle mouse button pans until somebody says the lasso', async () => {
  const one = (await fresh()).middleButton
  expect(one.does).toBe('hand')
  for (const does of ['lasso', 'hand']) {
    one.set(does)
    expect((await fresh()).middleButton.does).toBe(does)
  }
  world.held.set('orden:middle-button', 'magic')
  expect((await fresh()).middleButton.does).toBe('hand')
})
test('a pen is as wide on the page at every zoom until somebody says the screen', async () => {
  const one = (await fresh()).penWidth
  expect(one.does).toBe('page')
  for (const does of ['screen', 'page']) {
    one.set(does)
    expect((await fresh()).penWidth.does).toBe(does)
  }
  world.held.set('orden:pen-width', 'magic')
  expect((await fresh()).penWidth.does).toBe('page')
})
