import { describe, expect, test } from 'vitest'
import { DIVIDER, type MenuEntry, type MenuItem } from '../../../ui-kit/src/api'
import { ChatPage } from './chat.svelte'
import { messageMenu } from './message-menu'
import { LUCILE, seeded } from './seed'
import { useStore } from './source.svelte'

const GESTURES = { reply: () => undefined, quote: () => undefined, edit: () => undefined, forward: () => undefined }
const groups = (rows: MenuEntry[]) =>
  rows
    .reduce<string[][]>(
      (all, one) => (one === DIVIDER ? [...all, []] : [...all.slice(0, -1), [...(all.at(-1) ?? []), one.label]]),
      [[]],
    )
    .filter((one) => one.length)
function opened() {
  const { store, thesis } = seeded()
  useStore(store)
  const page = new ChatPage(thesis)
  const mine = page.messages.find((one) => one.author === page.me && !one.deleted && !one.poll)
  const theirs = page.messages.find((one) => one.author === LUCILE && !one.deleted)
  if (!mine || !theirs) throw new Error('the seeded chat has no message of each')
  return { page, mine, theirs }
}
describe('the menu of a message (lxorb/orden-issues#1904)', () => {
  test('groups mark unread and copy, then pin, save, link and reminder, and ends with delete', () => {
    const { page, mine } = opened()
    const shown = groups(messageMenu(page, mine, page.view.role, GESTURES))
    expect(shown[0]).toEqual(['Mark unread', 'Copy text'])
    expect(shown[1]).toEqual([
      mine.pinned ? 'Unpin message' : 'Pin message',
      'Save message',
      'Copy link',
      'Add a reminder',
    ])
    expect(shown.at(-1)).toEqual(['Delete message'])
    page.close()
  })
  test('gives every row an icon, and has no delete on somebody else’s message without the right', () => {
    const { page, theirs } = opened()
    const rows = messageMenu(page, theirs, 'write', GESTURES).filter((one): one is MenuItem => one !== DIVIDER)
    expect(rows.filter((one) => !one.icon)).toEqual([])
    expect(rows.filter((one) => one.label === 'Report' || one.label.startsWith('Block')).map((one) => one.red)).toEqual(
      [true, true],
    )
    expect(rows.map((one) => one.label)).not.toContain('Delete message')
    page.close()
  })
  test('offers the reminder times as a submenu, the last a custom one', async () => {
    const { page, theirs } = opened()
    const remind = messageMenu(page, theirs, page.view.role, GESTURES).find(
      (one): one is MenuItem => one !== DIVIDER && one.label === 'Add a reminder',
    )
    const times = (await remind?.more?.()) ?? []
    expect(times.map((one) => (one === DIVIDER ? '-' : one.label))).toEqual([
      'In 30 min',
      'In 1 hour',
      'In 3 hours',
      'Tomorrow at 9:00',
      'Monday at 9:00',
      'Custom…',
    ])
    expect(times.every((one) => one !== DIVIDER && one.icon)).toBe(true)
    page.close()
  })
  test('on a touch screen starts with reply, quote and forward, since there is no hover bar', () => {
    const { page, theirs } = opened()
    expect(groups(messageMenu(page, theirs, page.view.role, GESTURES, true))[0]).toEqual(['Reply', 'Quote', 'Forward'])
    page.close()
  })
})
