import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { browser, notes } from './bring'

const { ends, began, pickFiles, parts } = vi.hoisted(() => ({
  ends: [] as (() => void)[],
  began: [] as string[],
  parts: { come: Promise.resolve() },
  pickFiles: vi.fn(() => Promise.resolve([new File(['one'], 'One.md')])),
}))
vi.mock('./browsers', async (real) => ({
  ...(await real<object>()),
  foundBrowsers: () => Promise.resolve([{ browser: 'chrome', profiles: [{ browser: 'chrome', path: '' }] }]),
}))
vi.mock('./browser-landing', () => ({
  landBrowser: () => {
    began.push('chrome')
    return new Promise((_, reject) => ends.push(() => reject(new Error('locked'))))
  },
}))
vi.mock('../../ui-controls/src/api', () => ({ pickFiles }))
vi.mock('./read', async (real) => ({
  ...(await real<object>()),
  readers: () => parts.come,
  recognised: () => {
    began.push('files')
    throw new Error('gone')
  },
}))
test('what is asked for during an import is picked at once and comes after it, and the same browser comes once', async () => {
  const chrome = browser('chrome')
  await vi.waitFor(() => expect(began).toEqual(['chrome']))
  const again = browser('chrome')
  const files = notes('files')
  await vi.waitFor(() => expect(pickFiles).toHaveBeenCalled())
  expect(began).toEqual(['chrome'])
  ends[0]?.()
  expect(await chrome).toEqual(['locked'])
  expect(await again).toEqual(['locked'])
  expect(await files).toEqual({ picked: true, trouble: 'gone' })
  expect(began).toEqual(['chrome', 'files'])
})
test('files picked before their readers are here hold up no other import', async () => {
  began.length = 0
  ends.length = 0
  let arrive = (): void => undefined
  parts.come = new Promise((go) => (arrive = go))
  const files = notes('files')
  await vi.waitFor(() => expect(pickFiles).toHaveBeenCalled())
  const chrome = browser('chrome')
  await vi.waitFor(() => expect(began).toEqual(['chrome']))
  ends[0]?.()
  expect(await chrome).toEqual(['locked'])
  arrive()
  expect(await files).toEqual({ picked: true, trouble: 'gone' })
  expect(began).toEqual(['chrome', 'files'])
})
