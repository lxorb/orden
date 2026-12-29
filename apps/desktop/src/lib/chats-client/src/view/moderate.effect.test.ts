import { afterEach, describe, expect, test, vi } from 'vitest'
import { DIVIDER, type MenuEntry, prompt } from '../../../ui-kit/src/api'
import { messageMenu } from './message-menu'
import { blockPerson, moderationRows, reportMessage, told } from './moderate.svelte'
import { conversation, LUCILE } from './seed'
import { pulledBy, replies } from './swipe'

const labels = (rows: MenuEntry[]) => rows.flatMap((one) => (one === DIVIDER ? [] : [one.label]))
afterEach(() => {
  vi.restoreAllMocks()
  told.clear()
})
describe('report and block, from a message (#2286)', () => {
  test('sit last in the menu of somebody else’s message, and nowhere on one’s own', async () => {
    const { page, theirs, mine } = await conversation()
    const rows = labels(messageMenu(page, theirs))
    expect(rows.slice(-2)).toEqual(['Report', 'Block Lucile'])
    expect(labels(messageMenu(page, mine))).not.toContain('Report')
    expect(labels(moderationRows(page, { ...theirs, author: 'program:bot' }))).toEqual([])
    expect(labels(moderationRows(page, { ...theirs, deleted: true }))).toEqual([])
    page.close()
  })
  test('offer the six reasons, send the one picked at once and thank, and send nothing when let go', async () => {
    const { store, page, theirs } = await conversation()
    const sent = vi.spyOn(store, 'report').mockResolvedValue(true)
    const asked = vi.spyOn(prompt, 'choose').mockResolvedValueOnce('harassment').mockResolvedValueOnce(null)
    await reportMessage(page, theirs)
    expect(asked.mock.calls[0]?.[1].options.map((one) => one.label)).toEqual([
      'Spam',
      'Harassment or bullying',
      'Hate',
      'Violence or threats',
      'Sexual content',
      'Something else',
    ])
    expect(sent).toHaveBeenCalledWith(page.id, { message: theirs.id }, 'harassment')
    expect([told.chat, told.words, told.failed]).toEqual([page.id, 'Reported. Thank you.', false])
    told.clear()
    await reportMessage(page, theirs)
    expect(sent).toHaveBeenCalledTimes(1)
    expect(told.words).toBeNull()
    page.close()
  })
  test('say so when a report or a block did not reach the account', async () => {
    const { store, page, theirs } = await conversation()
    vi.spyOn(store, 'report').mockResolvedValue(false)
    vi.spyOn(prompt, 'choose').mockResolvedValue('spam')
    await reportMessage(page, theirs)
    expect([told.words, told.failed]).toEqual(['The report could not be sent. Try again.', true])
    vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
    vi.spyOn(store, 'block').mockResolvedValue(false)
    await blockPerson(page.id, LUCILE, 'Lucile')
    expect([told.words, told.failed]).toEqual(['Lucile could not be blocked. Try again.', true])
    page.close()
  })
  test('block only once confirmed', async () => {
    const { store, page } = await conversation()
    const blocked = vi.spyOn(store, 'block').mockResolvedValue(true)
    const sure = vi.spyOn(prompt, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await blockPerson(page.id, LUCILE, 'Lucile')
    expect(blocked).not.toHaveBeenCalled()
    await blockPerson(page.id, LUCILE, 'Lucile')
    expect(sure.mock.calls[1]?.[1]).toMatchObject({ title: 'Block Lucile?', confirmLabel: 'Block', danger: true })
    expect(blocked).toHaveBeenCalledWith(LUCILE)
    expect(told.words).toBe('Lucile is blocked.')
    page.close()
  })
})
test('a vote that comes after the end of its poll is taken back, and the reader is told why (lxorb/orden-issues#3379)', async () => {
  const { page } = await conversation()
  await page.post('', { poll: { question: 'Where', answers: ['Here', 'There'], several: false, ends: Date.now() - 1 } })
  const poll = await vi.waitFor(() => {
    const last = page.messages.at(-1)
    if (!last?.poll || last.sending) throw new Error('the poll has not come yet')
    return last
  })
  page.vote(poll, [0])
  await vi.waitFor(() => expect([told.chat, told.words]).toEqual([page.id, 'This poll is over.']))
  expect(page.messages.at(-1)).toMatchObject({ sending: false, refused: null, poll: { votes: {} } })
  page.close()
})
describe('a swipe to reply (#2286)', () => {
  test('follows the finger to the right alone, and gives way to a scroll', () => {
    expect(pulledBy(4, 2, false)).toBe(0)
    expect(pulledBy(-40, 2, false)).toBe(0)
    expect(pulledBy(30, 2, false)).toBe(30)
    expect(pulledBy(300, 2, true)).toBe(80)
    expect(pulledBy(-30, 2, true)).toBe(0)
    expect(pulledBy(3, 40, false)).toBeNull()
    expect(pulledBy(30, 40, true)).toBe(30)
  })
  test('replies once let go far enough to the right and not mostly down', () => {
    expect(replies(60, 4)).toBe(true)
    expect(replies(40, 4)).toBe(false)
    expect(replies(-60, 4)).toBe(false)
    expect(replies(60, 40)).toBe(false)
  })
})
