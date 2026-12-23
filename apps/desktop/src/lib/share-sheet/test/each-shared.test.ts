import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { eachShared } from '../src/api'

let held = ''
beforeEach(() => {
  held = 'a link'
  vi.stubGlobal('__ORDEN_SYSTEM__', { shared: () => held, sharedDone: () => (held = '') })
})
afterEach(() => vi.unstubAllGlobals())

test('a share waits in the phone until it was asked about, and one that could not be asked about stays for the next time', async () => {
  const ask = vi.fn(() => Promise.reject(new Error('it did not load')))
  const take = eachShared(ask)
  take('word')
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
  expect(held).toBe('a link')
  ask.mockImplementation(() => Promise.resolve() as never)
  await vi.waitFor(() => {
    take('word')
    expect(ask).toHaveBeenCalledTimes(2)
  })
  await vi.waitFor(() => expect(held).toBe(''))
})
test('a share heard of twice is asked about once, and one that came meanwhile is asked about next', async () => {
  const asked: string[] = []
  const take = eachShared(async (said) => {
    asked.push(said)
    if (said === 'a link') held = 'a newer link'
    take('word')
    await Promise.resolve()
  })
  take('word')
  await vi.waitFor(() => expect(held).toBe(''))
  expect(asked).toEqual(['a link', 'a newer link'])
})
test('a share that came while an older one could not be asked about is asked about at once', async () => {
  const asked: string[] = []
  const take = eachShared((said) => {
    asked.push(said)
    if (said === 'a newer link') return Promise.resolve()
    held = 'a newer link'
    return Promise.reject(new Error('it did not load'))
  })
  take('word')
  await vi.waitFor(() => expect(held).toBe(''))
  expect(asked).toEqual(['a link', 'a newer link'])
})
