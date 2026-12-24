import { withLook } from '../look'
import '../../src/lib/sync-ports'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Held } from '../../src/lib/sync-client/src/asking.svelte'

vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  platform: () => 'windows',
  invoke: withLook((command: string, args?: Record<string, unknown>) =>
    Promise.resolve(command === 'read_note' ? `# ${String(args?.path)}` : undefined),
  ),
}))
const { overlays } = await import('../../src/lib/ui-kit/src/overlays')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { asking, QUIET } = await import('../../src/lib/sync-client/src/asking.svelte')
const { connectFake } = await import('../../src/lib/sync-client/test/fake-engine.svelte')
const side = (device: string, at: number, text: string) => ({ device, at, excerpt: { text, marks: [] } })
const held = (id: string): Held => ({
  id,
  path: `/space/${id}.md`,
  name: id,
  mine: side('Laptop', 1_000, 'We meet at noon.'),
  theirs: side('iPhone', 2_000, 'We meet at one.'),
})
let fake: ReturnType<typeof connectFake>
function inFront(id: string) {
  workspace.activeTabId = workspace.tabs.find((one) => one.path === `/space/${id}.md`)!.id
  flushSync()
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const button = (at: number) => [...document.querySelectorAll<HTMLButtonElement>('.keep, .both')][at]
const tap = (one: Element | null | undefined) =>
  one?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
beforeEach(async () => {
  for (const id of ['Plan', 'Trip', 'Other']) await workspace.open(`/space/${id}.md`)
  inFront('Other')
  fake = connectFake([held('Plan'), held('Trip')])
  flushSync()
  await import('../../src/lib/sync-client/src/Diverged.svelte')
  await Promise.resolve()
  flushSync()
})
afterEach(async () => {
  fake.stop()
  flushSync()
  await vi.waitFor(() => expect(dialog()).toBeNull())
  workspace.tabs = []
  vi.useRealTimers()
  vi.restoreAllMocks()
})
test('a note that went two ways asks with both words once it is in front, the keys rest and nothing covers it', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  expect(dialog()).toBeNull()
  const off = overlays.show(() => undefined)
  inFront('Plan')
  expect(dialog()).toBeNull()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
  off()
  flushSync()
  expect(dialog()).toBeNull()
  vi.advanceTimersByTime(QUIET)
  flushSync()
  expect(dialog()?.getAttribute('aria-label')).toBe('Plan')
  expect(dialog()?.textContent).toContain('We meet at noon.')
  expect(dialog()?.textContent).toContain('We meet at one.')
})
test.each(['mine', 'theirs', 'both'] as const)(
  'the answer %s is the one given, and only for that note',
  async (answer) => {
    const opened = vi.spyOn(workspace, 'openRow').mockResolvedValue(undefined)
    inFront('Plan')
    const at = { mine: 'noon', theirs: 'one' }
    const cards = [...document.querySelectorAll('.side')]
    if (answer === 'both') tap(document.querySelector('.both'))
    else tap(cards.find((card) => card.textContent.includes(at[answer]))?.querySelector('.keep'))
    await vi.waitFor(() => expect(fake.engine.held.answered).toEqual([['Plan', answer]]))
    flushSync()
    expect(asking.asked).toBeNull()
    if (answer === 'both') await vi.waitFor(() => expect(opened.mock.calls[0]?.[0]).toBe('/space/Plan (Laptop).md'))
  },
)
test('an answer that does not go through says so and the question stays', async () => {
  fake.engine.held.failing = new Error('the account could not be reached')
  inFront('Plan')
  tap(button(0))
  await vi.waitFor(() => expect(dialog()?.textContent).toContain('the account could not be reached'))
  expect(fake.engine.held.notes.map((one) => one.id)).toEqual(['Plan', 'Trip'])
})
test('Escape answers nothing, and the note asks again when it is next in front', () => {
  inFront('Plan')
  expect(overlays.escape()).toBe(true)
  flushSync()
  expect(asking.asked).toBeNull()
  expect(fake.engine.held.answered).toEqual([])
  inFront('Other')
  inFront('Plan')
  expect(asking.asked?.id).toBe('Plan')
})
test('a key already on its way as the question comes up answers nothing', async () => {
  vi.spyOn(performance, 'now').mockReturnValue(10_000)
  inFront('Plan')
  const enter = (at: number) => {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })
    Object.defineProperty(click, 'timeStamp', { value: at })
    document.activeElement?.dispatchEvent(click)
  }
  enter(10_000)
  flushSync()
  expect(fake.engine.held.answered).toEqual([])
  enter(10_500)
  await vi.waitFor(() => expect(fake.engine.held.answered).toEqual([['Plan', 'theirs']]))
})
