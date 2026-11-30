import { afterEach, describe, expect, test, vi } from 'vitest'
import { DIVIDER, type MenuEntry, prompt } from '../../../ui-kit/src/api'
import { ChatPage } from './chat.svelte'
import { messageMenu } from './message-menu'
import { blockPerson, moderationRows, REASONS, reportMessage, told } from './moderate.svelte'
import { LUCILE, seeded } from './seed'
import { useStore } from './source.svelte'
import { pulledBy, replies } from './swipe'

const GESTURES = { reply: () => undefined, quote: () => undefined, edit: () => undefined, forward: () => undefined }
const labels = (rows: MenuEntry[]) => rows.flatMap((one) => (one === DIVIDER ? [] : [one.label]))
function opened() {
  const { store, thesis } = seeded()
  useStore(store)
  const page = new ChatPage(thesis)
  const theirs = page.messages.find((one) => one.author === LUCILE && !one.deleted)
  const mine = page.messages.find((one) => one.author === page.me && !one.deleted)
  if (!theirs || !mine) throw new Error('the seeded chat has no message of each')
  return { store, page, theirs, mine }
}
afterEach(() => {
  vi.restoreAllMocks()
  told.clear()
})
describe('report and block, from a message (#2286)', () => {
  test('sit last in the menu of somebody else’s message, and nowhere on one’s own', () => {
    const { page, theirs, mine } = opened()
    const rows = labels(messageMenu(page, theirs, page.view.role, GESTURES))
    expect(rows.slice(-2)).toEqual(['Report', 'Block Lucile'])
    expect(labels(messageMenu(page, mine, page.view.role, GESTURES))).not.toContain('Report')
    expect(labels(moderationRows(page, { ...theirs, author: 'program:bot' }))).toEqual([])
    expect(labels(moderationRows(page, { ...theirs, deleted: true }))).toEqual([])
    page.close()
  })
  test('offer the six reasons, send the one picked at once and thank, and send nothing when let go', async () => {
    const { store, page, theirs } = opened()
    const sent = vi.spyOn(store, 'report').mockResolvedValue(true)
    const asked = vi.spyOn(prompt, 'choose').mockResolvedValueOnce('harassment').mockResolvedValueOnce(null)
    await reportMessage(page, theirs)
    expect(asked.mock.calls[0]?.[0].options.map((one) => one.label)).toEqual([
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
    expect(REASONS).toHaveLength(6)
    page.close()
  })
  test('say so when a report or a block did not reach the account', async () => {
    const { store, page, theirs } = opened()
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
    const { store, page } = opened()
    const blocked = vi.spyOn(store, 'block').mockResolvedValue(true)
    const sure = vi.spyOn(prompt, 'confirm').mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await blockPerson(page.id, LUCILE, 'Lucile')
    expect(blocked).not.toHaveBeenCalled()
    await blockPerson(page.id, LUCILE, 'Lucile')
    expect(sure.mock.calls[1]?.[0]).toMatchObject({ title: 'Block Lucile?', confirmLabel: 'Block', danger: true })
    expect(blocked).toHaveBeenCalledWith(LUCILE)
    expect(told.words).toBe('Lucile is blocked.')
    page.close()
  })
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
