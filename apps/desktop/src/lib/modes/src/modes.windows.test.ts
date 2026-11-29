import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const listeners: ((event: { key: string }) => void)[][] = []
async function aWindow() {
  const mine: ((event: { key: string }) => void)[] = []
  listeners.push(mine)
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: (event: { key: string }) => void) => {
      if (type === 'storage') mine.push(listener)
    },
  })
  vi.resetModules()
  const { modes } = await import('./modes.svelte')
  modes.restore()
  return modes
}
function storageMoved(except: number) {
  listeners.forEach((one, at) => {
    if (at !== except) for (const listener of one) listener({ key: 'orden:modes' })
  })
}
beforeEach(() => {
  listeners.length = 0
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('document', {
    documentElement: {
      style: { setProperty: () => undefined },
      dataset: {},
      toggleAttribute: () => true,
    },
  })
})
const stored = () => JSON.parse(localStorage.getItem('orden:modes') ?? '{}') as Record<string, unknown>
describe('settings across two windows', () => {
  test('a setting made in one is heard in the other, and its next write keeps it', async () => {
    const a = await aWindow()
    const b = await aWindow()
    a.setLineSpacing(2.1)
    storageMoved(0)
    expect(b.lineHeight).toBe(2.1)
    b.togglePunctuation()
    expect(stored().lineHeight).toBe(2.1)
    expect(stored().punctuation).toBe(true)
  })
  test('two writes before either has heard the other keep both', async () => {
    const a = await aWindow()
    const b = await aWindow()
    a.setLineSpacing(2.1)
    b.togglePunctuation()
    expect(stored().lineHeight).toBe(2.1)
    expect(stored().punctuation).toBe(true)
  })
  test('a field one window does not hold is not dropped by its write', async () => {
    const a = await aWindow()
    const b = await aWindow()
    a.setLineSpacing(2.1)
    const held = stored()
    localStorage.setItem('orden:modes', JSON.stringify({ ...held, somethingNew: true }))
    b.togglePunctuation()
    expect(stored().somethingNew).toBe(true)
  })
})
