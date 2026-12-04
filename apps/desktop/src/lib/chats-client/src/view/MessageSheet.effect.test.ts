import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { ChatPage } from './chat.svelte'
import { messageMenu } from './message-menu'
import { LUCILE, seeded } from './seed'
import { useStore } from './source.svelte'

const MessageSheet = (await import('./MessageSheet.svelte')).default
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  document.body.replaceChildren()
})
function held() {
  const { store, thesis } = seeded()
  useStore(store)
  const page = new ChatPage(thesis)
  const message = page.messages.find((one) => one.author === LUCILE && !one.deleted)
  if (!message) throw new Error('no message of Lucile')
  const ran: string[] = []
  const closed = vi.fn()
  const more = vi.fn()
  const rows = messageMenu(
    page,
    message,
    page.view.role,
    {
      reply: () => ran.push('reply'),
      quote: () => ran.push('quote'),
      edit: () => ran.push('edit'),
      forward: () => ran.push('forward'),
    },
    true,
  )
  shown = mount(MessageSheet, {
    target: document.body,
    props: { page, message, rows, canReact: true, onmore: more, onclose: closed },
  })
  flushSync()
  return { page, message, ran, closed, more }
}
const buttons = (selector: string) => [...document.querySelectorAll<HTMLButtonElement>(`${selector} button`)]
test('a held message opens a sheet: five quick reactions, the four most used actions as tiles, then its menu with an icon on every row, Report and Block last', () => {
  const { page } = held()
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
test('a quick reaction reacts and closes, a row closes and then runs, and the plus asks for the picker', () => {
  const { page, message, ran, closed, more } = held()
  const reacted = vi.spyOn(page, 'react')
  buttons('[data-message-reactions]')[0]?.click()
  expect(reacted).toHaveBeenCalledWith(message, expect.any(String))
  expect(closed).toHaveBeenCalledTimes(1)
  buttons('[data-message-sheet]')[0]?.click()
  expect([ran, closed.mock.calls.length]).toEqual([['reply'], 2])
  buttons('[data-message-reactions]').at(-1)?.click()
  expect(more).toHaveBeenCalledTimes(1)
  page.close()
})
