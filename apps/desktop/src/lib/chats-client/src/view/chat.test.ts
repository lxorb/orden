import { afterEach, expect, test, vi } from 'vitest'
import { seeded } from './seed'

afterEach(() => vi.useRealTimers())
test('a quote goes with the next post and leaves the composer', async () => {
  vi.useFakeTimers()
  const { store, page, theirs } = seeded()
  page.aside = { kind: 'quote', message: theirs }
  page.post('yes')
  expect(page.aside).toBeNull()
  await vi.advanceTimersByTimeAsync(store.delay + 10)
  expect(page.messages.at(-1)?.quote).toBe(theirs.id)
  page.close()
})
test('↑ edits the reader’s own last message', () => {
  const { page, mine } = seeded()
  expect(page.lastOwn()?.id).toBe(mine.id)
  page.close()
})
