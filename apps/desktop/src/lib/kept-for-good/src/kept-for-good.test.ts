import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0'
let agent: string
let kept: Map<string, string>
let answer: boolean
let asked: number
beforeEach(() => {
  vi.resetModules()
  agent = CHROME
  kept = new Map()
  answer = false
  asked = 0
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  })
  vi.stubGlobal('navigator', {
    get userAgent() {
      return agent
    },
    storage: {
      persist: () => {
        asked += 1
        return Promise.resolve(answer)
      },
      persisted: () => Promise.resolve(false),
      estimate: () => Promise.resolve({ quota: 0, usage: 0 }),
    },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})
test('asks the browser to keep what is here once, and not again after it said no', async () => {
  const { keptForGood } = await import('./kept-for-good.svelte')
  await keptForGood.ask()
  await keptForGood.ask()
  expect(asked).toBe(1)
  expect(keptForGood.held).toBe(false)
  vi.resetModules()
  const later = await import('./kept-for-good.svelte')
  await later.keptForGood.ask()
  expect(asked).toBe(1)
  answer = true
  await later.keptForGood.again()
  expect(asked).toBe(2)
  expect(later.keptForGood.held).toBe(true)
})
test('Firefox, which lays its own question over the page, is asked only by a press', async () => {
  agent = FIREFOX
  const { keptForGood } = await import('./kept-for-good.svelte')
  await keptForGood.ask()
  expect(asked).toBe(0)
  await keptForGood.again()
  expect(asked).toBe(1)
})
