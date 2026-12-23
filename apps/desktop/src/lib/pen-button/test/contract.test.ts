import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const disk = memoryStorage()
const windows = new EventTarget()
vi.stubGlobal('localStorage', disk)
vi.stubGlobal('window', windows)
async function started() {
  return (await fresh()).penButton
}
function fresh() {
  vi.resetModules()
  return import('../src/api')
}
beforeEach(() => disk.clear())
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
    disk.setItem('orden:pen-button', 'magic')
    expect((await started()).does).toBe('erase')
  })
  test('follows a choice made in another window', async () => {
    const one = await started()
    disk.setItem('orden:pen-button', 'lasso')
    windows.dispatchEvent(Object.assign(new Event('storage'), { key: 'orden:pen-button' }))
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
  disk.setItem('orden:middle-button', 'magic')
  expect((await fresh()).middleButton.does).toBe('hand')
})
test('a pen is as wide on the page at every zoom until somebody says the screen', async () => {
  const one = (await fresh()).penWidth
  expect(one.does).toBe('page')
  for (const does of ['screen', 'page']) {
    one.set(does)
    expect((await fresh()).penWidth.does).toBe(does)
  }
  disk.setItem('orden:pen-width', 'magic')
  expect((await fresh()).penWidth.does).toBe('page')
})
