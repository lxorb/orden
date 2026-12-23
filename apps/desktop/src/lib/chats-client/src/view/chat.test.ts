import { expect, test, vi } from 'vitest'
import { ChatPage } from './chat.svelte'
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
test('a jump to a message of the chat takes away replies that cover it, and leaves replies beside it (lxorb/orden-issues#2560)', async () => {
  const { page, mine, theirs } = await conversation()
  for (const narrow of [true, false]) {
    const open = new ChatPage(page.id, () => narrow)
    open.reply(theirs.id)
    await open.jump(mine.id)
    expect([open.replying, open.flashed]).toEqual([narrow ? null : theirs.id, mine.id])
    open.membersOver = true
    expect(open.covered).toBe(narrow)
    await open.jump(mine.id)
    expect(open.covered).toBe(false)
    open.close()
  }
  page.close()
})
