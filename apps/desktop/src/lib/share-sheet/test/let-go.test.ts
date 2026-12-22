import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { letGo } from '../src/api'

let held = ''
beforeEach(() => {
  held = 'a link'
  vi.stubGlobal('__ORDEN_SYSTEM__', { shared: () => held, sharedDone: () => (held = '') })
})
afterEach(() => vi.unstubAllGlobals())

test('a share waits in the phone until it was asked about, and one that could not be asked about stays', async () => {
  await expect(letGo('word', held, () => Promise.reject(new Error('it did not load')))).rejects.toThrow('did not load')
  expect(held).toBe('a link')
  const answer = await letGo('word', held, async () => {
    expect(held).toBe('a link')
    return 'kept'
  })
  expect(answer).toBe('kept')
  expect(held).toBe('')
})
test('a share that came while the one before was asked about is not let go with it', async () => {
  await letGo('word', held, async () => (held = 'a newer link'))
  expect(held).toBe('a newer link')
})
