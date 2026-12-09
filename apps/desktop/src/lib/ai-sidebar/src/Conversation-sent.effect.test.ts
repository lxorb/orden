import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => {
  const { reactive } = await import('../../../../test/effects/runes.svelte')
  return {
    chat: reactive({
      queue: [] as unknown[],
      turns: [] as unknown[],
      head: { id: 'c1', parent: null, kept: true },
      thread: null,
      heads: [] as unknown[],
      every: [] as unknown[],
      unread: new Set<string>(),
      states: new Map<string, string>(),
      pin: () => undefined,
      archive: () => undefined,
      openThread: () => undefined,
      saw: () => Promise.resolve(),
      threadOf: () => null,
      running: [] as string[],
      working: () => false,
      pending: {},
      steering: {},
      trouble: null,
      unfolded: false,
      resets: {},
      models: {},
      root: '/n/Work',
      provider: null,
    }),
  }
})
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
  },
)
const { chat } = (await import('../../ai-chat/src/store/chat.svelte')) as unknown as {
  chat: { turns: unknown[]; running: string[]; pending: Record<string, { text: string; attachments: unknown[] }> }
}
const Conversation = (await import('./Conversation.svelte')).default
const said = (id: string, text: string) => ({ id, role: 'you', at: 0, parts: [], draft: { text, attachments: [] } })
const answer = (id: string, text: string) => ({ id, role: 'model', at: 0, parts: [{ kind: 'text', text }] })
test('a question just sent leaves the answer before it as it was, not drawn again as one being written', () => {
  chat.turns = [said('u1', 'Herons?'), answer('m1', 'Herons stand still.')]
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(Conversation, { target, props: { ready: true } })
  flushSync()
  const before = target.querySelector('.words')
  expect(before?.classList.contains('live')).toBe(false)
  chat.pending = { c1: { text: 'And egrets?', attachments: [] } }
  chat.running = ['c1']
  flushSync()
  expect(target.querySelector('.words.live')).toBeNull()
  expect(target.querySelector('.words')).toBe(before)
  chat.pending = {}
  chat.turns = [...chat.turns, said('u2', 'And egrets?'), answer('m2', 'Egrets')]
  flushSync()
  expect(target.querySelectorAll('.words.live')).toHaveLength(1)
  expect(target.querySelector('.words')).toBe(before)
  void unmount(shown)
  target.remove()
})
