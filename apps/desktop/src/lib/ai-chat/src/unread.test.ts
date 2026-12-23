import { beforeEach, expect, test, vi } from 'vitest'

const heads = vi.hoisted(() => new Map<string, unknown[]>())
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<object>()),
  isNative: true,
  isDesktop: true,
  invoke: (command: string, args: Record<string, unknown>) =>
    Promise.resolve(command === 'ai_threads_list' ? (heads.get(String(args.space)) ?? []) : null),
}))
const head = (id: string, more: object) => ({
  id,
  title: id,
  provider: 'p',
  model: 'm',
  updated: 1,
  words: '',
  ...more,
})
const started = () => import('./unread.svelte')
beforeEach(() => {
  heads.clear()
  vi.resetModules()
})
test('after a restart, a chat answered since it was seen puts the dot up, panel unopened', async () => {
  heads.set('work', [head('read', { answered: 1, seen: 2 })])
  heads.set('home', [head('parent', { answered: 1, seen: 2 }), head('helper', { parent: 'parent', answered: 3 })])
  const { chatsUnread, lookAtLaunch } = await started()
  await lookAtLaunch(['work', 'home'])
  expect(chatsUnread.any).toBe(true)
})
test('and nothing unread leaves it down', async () => {
  heads.set('work', [head('read', { answered: 1, seen: 2 }), head('quiet', {})])
  const { chatsUnread, lookAtLaunch } = await started()
  await lookAtLaunch(['work'])
  expect(chatsUnread.any).toBe(false)
})
test('once the panel keeps the dot, the launch’s look leaves it alone', async () => {
  heads.set('work', [head('new', { answered: 3 })])
  const { chatsUnread, lookAtLaunch, panelKeepsUnread } = await started()
  panelKeepsUnread()
  await lookAtLaunch(['work'])
  expect(chatsUnread.any).toBe(false)
})
test('a chat store that would not load is asked for again', async () => {
  vi.useFakeTimers()
  let loads = 0
  vi.doMock('./store/chat.svelte', () => {
    loads += 1
    if (loads < 3) throw new Error('offline')
    return { chat: { head: { kept: true, archived: false }, listing: false } }
  })
  try {
    const { archiveTool } = await started()
    expect(archiveTool.shown?.()).toBe(false)
    await vi.waitFor(() => expect(loads).toBe(2))
    await vi.waitFor(() => expect(archiveTool.shown?.()).toBe(true))
  } finally {
    vi.doUnmock('./store/chat.svelte')
    vi.useRealTimers()
  }
})
test('an archived chat answered since it was seen leaves it down (#2050)', async () => {
  heads.set('work', [head('shelved', { answered: 3, seen: 1, archived: true })])
  const { chatsUnread, lookAtLaunch } = await started()
  await lookAtLaunch(['work'])
  expect(chatsUnread.any).toBe(false)
})
