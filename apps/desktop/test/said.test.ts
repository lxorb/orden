import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { said } from '../src/lib/ui-kit/src/api'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
})
test('the live region says what it was told, empties itself after a while, and says nothing about nothing', () => {
  said.say('Syncing')
  said.say('   ')
  expect(said.words).toBe('Syncing')
  vi.advanceTimersByTime(4000)
  expect(said.words).toBe('')
})
test('says the same thing twice by emptying first, and never puts an older sentence back over a newer one', async () => {
  said.say('Sync failed')
  said.say('Sync failed')
  expect(said.words).toBe('')
  await Promise.resolve()
  expect(said.words).toBe('Sync failed')
  said.say('Sync failed')
  said.say('Saved')
  await Promise.resolve()
  expect(said.words).toBe('Saved')
})
