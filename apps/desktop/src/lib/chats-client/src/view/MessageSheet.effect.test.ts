import type { Message } from '@orden/chats'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { menu, viewport } from '../../../ui-kit/src/api'
import { conversation } from './seed'

interface Sheet {
  show: (event: MouseEvent, message: Message) => void
  point: (event: PointerEvent) => void
  acting: () => string | null
}
const MessageSheet = (await import('./MessageSheet.svelte')).default
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  vi.restoreAllMocks()
  if (shown) void unmount(shown)
  shown = undefined
  document.body.replaceChildren()
})
async function held() {
  vi.spyOn(viewport, 'touch', 'get').mockReturnValue(true)
  const { page, theirs: message } = await conversation()
  const sheet = mount(MessageSheet, { target: document.body, props: { page } }) as Sheet
  shown = sheet
  const row = document.body.appendChild(document.createElement('div'))
  const show = () => {
    row.addEventListener('contextmenu', (event) => sheet.show(event, message), { once: true })
    row.dispatchEvent(new MouseEvent('contextmenu'))
    flushSync()
  }
  show()
  return { page, message, show }
}
const open = () => document.querySelector('[role=dialog]') !== null
const buttons = (selector: string) => [...document.querySelectorAll<HTMLButtonElement>(`${selector} button`)]
test('a held message opens a sheet: five quick reactions, the four most used actions as tiles, then its menu with an icon on every row, Report and Block last', async () => {
  const { page } = await held()
  expect(document.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe('Message')
  const quick = buttons('[data-message-reactions]')
  expect(quick).toHaveLength(6)
  expect(quick.at(-1)?.getAttribute('aria-label')).toBe('More reactions')
  expect(new Set(quick.slice(0, 5).map((one) => one.textContent.trim())).size).toBe(5)
  const rows = buttons('[data-message-sheet]').map((one) => one.textContent.trim())
  expect(rows[0]).toBe('Reply')
  expect(rows.slice(-2)).toEqual(['Report', 'Block Lucile'])
  expect(document.querySelector('[data-message-sheet] hr + hr')).toBeNull()
  const bare = buttons('[data-message-sheet]').filter((one) => !one.querySelector('svg'))
  expect(bare.map((one) => one.textContent.trim())).toEqual([])
  expect(buttons('[data-message-sheet] .tiles').map((one) => one.textContent.trim())).toEqual([
    'Reply',
    'Quote',
    'Forward',
    'Copy text',
  ])
  page.close()
})
test('the message acted on is the one under the pointer, and the one of the menu for as long as that is open (lxorb/orden-issues#3485)', async () => {
  const { page, theirs: message } = await conversation()
  const sheet = mount(MessageSheet, { target: document.body, props: { page } }) as Sheet
  shown = sheet
  const row = document.body.appendChild(document.createElement('div'))
  row.dataset.message = message.id
  row.addEventListener('pointerover', sheet.point)
  row.addEventListener('pointerleave', sheet.point)
  row.addEventListener('contextmenu', (event) => sheet.show(event, message))
  const pointer = (type: string, pointerType = 'mouse') => row.dispatchEvent(new PointerEvent(type, { pointerType }))
  pointer('pointerover', 'touch')
  expect(sheet.acting()).toBeNull()
  pointer('pointerover')
  expect(sheet.acting()).toBe(message.id)
  row.dispatchEvent(new MouseEvent('contextmenu'))
  pointer('pointerleave')
  expect(sheet.acting()).toBe(message.id)
  menu.hide()
  expect(sheet.acting()).toBeNull()
  page.close()
})
test('a quick reaction reacts and closes, a row closes and then runs, and the plus asks for the picker', async () => {
  const { page, message, show } = await held()
  const reacted = vi.spyOn(page, 'react')
  buttons('[data-message-reactions]')[0]?.click()
  expect(reacted).toHaveBeenCalledWith(message, expect.any(String))
  await vi.waitFor(() => expect(open()).toBe(false))
  show()
  buttons('[data-message-sheet]')[0]?.click()
  expect(page.replying).toBe(message.id)
  await vi.waitFor(() => expect(open()).toBe(false))
  show()
  buttons('[data-message-reactions]').at(-1)?.click()
  page.picking?.pick('🎉')
  expect(reacted).toHaveBeenLastCalledWith(message, '🎉')
  await vi.waitFor(() => expect(open()).toBe(false))
  page.close()
})
