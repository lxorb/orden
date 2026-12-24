import { expect, test, vi } from 'vitest'
import { ChatPage } from './chat.svelte'
import { conversation } from './seed'

test('a quote goes with the next post and leaves the composer, and ↑ edits the reader’s own last message', async () => {
  const { page, mine, theirs } = await conversation()
  expect(page.lastOwn()?.id).toBe(mine.id)
  page.doing = { t: 'quote', message: theirs }
  await page.post('yes')
  expect(page.doing).toBeNull()
  await vi.waitFor(() => expect(page.messages.at(-1)).toMatchObject({ body: 'yes', quote: theirs.id }))
  page.close()
})
test('sending puts the reader at the end, with the newest messages, wherever the chat was open (lxorb/orden-issues#2566)', async () => {
  const { page, mine } = await conversation()
  page.place = { key: mine.id, offset: 0 }
  page.repliesAtEnd = false
  const latest = vi.spyOn(page.view, 'latest')
  vi.spyOn(page.view, 'atEnd', 'get').mockReturnValueOnce(false)
  await page.post('a reply', { parent: mine.id })
  expect([page.place, page.repliesAtEnd]).toEqual([{ key: mine.id, offset: 0 }, true])
  expect(latest).not.toHaveBeenCalled()
  await page.post('at the end')
  expect(page.place).toBe('end')
  expect(latest).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(page.messages.at(-1)?.body).toBe('at the end'))
  expect(page.view.atEnd).toBe(true)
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
