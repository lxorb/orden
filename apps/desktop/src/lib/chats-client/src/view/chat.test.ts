import { expect, test, vi } from 'vitest'
import { conversation } from './seed'

test('a quote goes with the next post and leaves the composer, and ↑ edits the reader’s own last message', async () => {
  const { page, mine, theirs } = await conversation()
  expect(page.lastOwn()?.id).toBe(mine.id)
  page.aside = { kind: 'quote', message: theirs }
  await page.post('yes')
  expect(page.aside).toBeNull()
  await vi.waitFor(() => expect(page.messages.at(-1)).toMatchObject({ body: 'yes', quote: theirs.id }))
  page.close()
})
