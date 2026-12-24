import { afterEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => {
  const heard = new Map<string, () => void>()
  const chats = { ready: false, list: [], heard: vi.fn(), watch: (run: () => void) => heard.set('drawn', run) }
  const hub = {
    leads: true,
    on: (type: string, run: () => void) => heard.set(type, run),
    opened: (run: () => void) => heard.set('opened', run),
  }
  return { heard, chats, hub, answer: {} }
})
vi.mock('./store.svelte', () => ({ chats: world.chats }))
vi.mock('../../sync-client/src/api', () => ({ deviceActivity: () => ({ active: true }), hub: world.hub }))
vi.mock('./http', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listReminders: () => Promise.resolve(world.answer),
}))
afterEach(() => vi.useRealTimers())
test('the reminders are read again after a notice and a reconnect, and until that worked (lxorb/orden-issues#2867)', async () => {
  vi.useFakeTimers()
  await import('./notices')
  const { reminders } = await import('./view/reminders.svelte')
  const waits = (...ids: string[]) =>
    vi.waitFor(() => expect(reminders.waiting.map((one) => one.id)).toEqual(ids), { timeout: 30_000 })
  const holds = (...ids: string[]) => {
    const about = { chat: 'c_1', message: 'm', author: 'user:lu', seq: 1, line: 'x', sentAt: null }
    world.answer = { reminders: ids.map((id) => ({ id, ...about, at: Date.now() + 9e6 })) }
  }
  world.chats.ready = true
  world.heard.get('drawn')?.()
  await vi.advanceTimersByTimeAsync(100)
  holds('r1')
  await waits('r1')
  holds('r2')
  world.heard.get('chats')?.()
  await waits('r2')
  holds()
  world.heard.get('opened')?.()
  await waits()
  reminders.forget()
})
