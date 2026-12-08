import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

const drawnFor = vi.hoisted(() => [] as string[])
vi.mock('./drawn', async (actual) => {
  const real = await actual<typeof import('./drawn')>()
  return {
    ...real,
    answerHtml: (markdown: string, options?: { live?: boolean }) => {
      if (!options?.live) drawnFor.push(markdown)
      return real.answerHtml(markdown, options)
    },
  }
})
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
  chat: { turns: unknown[]; running: string[] }
}
const Conversation = (await import('./Conversation.svelte')).default
const PAIRS = 60
const answerOf = (at: number) => `Answer ${String(at)}: $x^{${String(at)}}$ and\n\n$$\n\\frac{${String(at)}}{2}\n$$`
const pair = (at: number) => [
  { id: `u${String(at)}`, role: 'you', at, parts: [], draft: { text: `Question ${String(at)}`, attachments: [] } },
  { id: `m${String(at)}`, role: 'model', at, parts: [{ kind: 'text', text: answerOf(at) }] },
]
test('a long chat draws each finished answer once, while an answer streams and while it is scrolled up', () => {
  chat.turns = Array.from({ length: PAIRS }, (_, at) => pair(at)).flat()
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(Conversation, { target, props: { ready: true } })
  flushSync()
  const talk = target.querySelector<HTMLElement>('.talk')
  if (!talk) throw new Error('no talk')
  const first = new Set(drawnFor)
  expect(first.size).toBeGreaterThan(10)
  expect(drawnFor).toHaveLength(first.size)
  drawnFor.length = 0
  const asked = pair(PAIRS)[0]
  chat.running = ['c1']
  for (const said of ['Here', 'Here is $y', 'Here is $y$ and more', 'Here is $y$ and more words']) {
    const live = { id: 'live', role: 'model', at: 1, parts: [{ kind: 'text', text: said }] }
    chat.turns = [...chat.turns.slice(0, PAIRS * 2), asked, live]
    flushSync()
  }
  chat.running = []
  flushSync()
  expect(drawnFor.filter((one) => first.has(one))).toEqual([])
  drawnFor.length = 0
  talk.scrollTop = 0
  talk.dispatchEvent(new Event('scroll'))
  flushSync()
  expect(drawnFor.length).toBeGreaterThan(0)
  expect(drawnFor.filter((one) => first.has(one))).toEqual([])
  expect(new Set(drawnFor).size).toBe(drawnFor.length)
  void unmount(shown)
  target.remove()
})
