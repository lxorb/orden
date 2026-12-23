import { describe, expect, test } from 'vitest'
import { DIVIDER, type MenuEntry, type MenuItem } from '../../../ui-kit/src/api'
import { messageMenu } from './message-menu'
import { conversation } from './seed'

const GESTURES = { reply: () => undefined, quote: () => undefined, edit: () => undefined, forward: () => undefined }
const groups = (rows: MenuEntry[]) =>
  rows
    .reduce<string[][]>(
      (all, one) => (one === DIVIDER ? [...all, []] : [...all.slice(0, -1), [...(all.at(-1) ?? []), one.label]]),
      [[]],
    )
    .filter((one) => one.length)
describe('the menu of a message (lxorb/orden-issues#1904)', () => {
  test('groups mark unread and copy, then pin, save, link and reminder, and ends with delete', async () => {
    const { page, mine } = await conversation()
    const shown = groups(messageMenu(page, mine, page.view.role, GESTURES))
    expect(shown[0]).toEqual(['Mark unread', 'Copy text'])
    expect(shown[1]).toEqual(['Pin message', 'Save message', 'Copy link', 'Add a reminder'])
    expect(shown.at(-1)).toEqual(['Delete message'])
    page.close()
  })
  test('gives every row an icon, and has no delete on somebody else’s message without the right', async () => {
    const { page, theirs } = await conversation()
    const rows = messageMenu(page, theirs, 'write', GESTURES).filter((one): one is MenuItem => one !== DIVIDER)
    expect(rows.filter((one) => !one.icon)).toEqual([])
    expect(rows.filter((one) => one.label === 'Report' || one.label.startsWith('Block')).map((one) => one.red)).toEqual(
      [true, true],
    )
    expect(rows.map((one) => one.label)).not.toContain('Delete message')
    page.close()
  })
})
