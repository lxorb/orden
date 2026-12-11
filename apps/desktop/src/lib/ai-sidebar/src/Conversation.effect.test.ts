import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

const panel = vi.hoisted(() => ({
  queue: [] as unknown[],
  turns: [] as unknown[],
  head: null,
  thread: null,
  heads: [] as unknown[],
  every: [] as unknown[],
  unread: new Set<string>(),
  states: new Map<string, string>(),
  pin: vi.fn(),
  archive: vi.fn(),
  openThread: vi.fn(),
  saw: vi.fn((_id: string) => Promise.resolve()),
  threadOf: (_id: string) => null,
  running: [] as string[],
  working: (_id: string): boolean => false,
  pending: {},
  steering: {},
  trouble: null,
  unfolded: false,
  resets: {},
  models: {},
  root: '/n/Work',
  provider: null,
}))
vi.mock('../../ai-chat/src/store/chat.svelte', () => ({ chat: panel }))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
  },
)
const Conversation = (await import('./Conversation.svelte')).default
const you = (id: string, text: string, attachments: unknown[] = [], at = 1) => ({
  id,
  role: 'you',
  at,
  parts: [],
  draft: { text, attachments },
})
const listed = (id: string, updated: number, more: object = {}) => ({
  id,
  title: id,
  updated,
  state: 'done',
  provider: 'p',
  model: 'm',
  ...more,
})
function draw() {
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(Conversation, { target, props: { ready: true } })
  flushSync()
  return { target, close: () => unmount(shown) }
}
test('two pasted screenshots both called image.png are drawn, both', () => {
  panel.turns = [
    you('u1', 'compare these', [
      { label: 'image.png', image: { mime: 'image/png', data: 'AA' } },
      { label: 'image.png', image: { mime: 'image/png', data: 'BB' } },
    ]),
  ]
  let drawn: { target: HTMLElement; close: () => void } | undefined
  expect(() => (drawn = draw())).not.toThrow()
  expect(drawn?.target.textContent).toContain('compare these')
  expect(drawn?.target.querySelectorAll('.went .shot img')).toHaveLength(2)
  drawn?.close()
})
test('the note in front, also @-mentioned, is drawn', () => {
  panel.turns = [
    you('u2', 'sum up', [
      { label: 'Plan.md', text: 'front' },
      { label: 'Plan.md', text: 'chip' },
    ]),
  ]
  let drawn: { target: HTMLElement; close: () => void } | undefined
  expect(() => (drawn = draw())).not.toThrow()
  drawn?.close()
})
test('a file sent along is named without Orden’s own ending, and a real file keeps its own (#2310)', () => {
  panel.turns = [
    you('u3', 'look', [
      { label: 'Plans/Board.canvas', text: 'a' },
      { label: 'Plan.md', text: 'b' },
      { label: 'Report.pdf', text: 'c' },
    ]),
  ]
  const drawn = draw()
  expect([...drawn.target.querySelectorAll('.went span')].map((one) => one.textContent)).toEqual([
    'Plans/Board',
    'Plan',
    'Report.pdf',
  ])
  void drawn.close()
})
test('the face shimmers under an answer under way, whatever it holds so far, and goes with its end (lxorb/orden-issues#1743)', () => {
  const words = { kind: 'text', text: 'A short update.' }
  const tool = { kind: 'tool', id: 't', verb: 'bash', args: {}, state: 'ok' }
  for (const parts of [[], [words], [words, tool]]) {
    panel.turns = [you('u4', 'go on'), { id: 'm4', role: 'model', at: 2, parts }]
    for (const working of [true, false]) {
      panel.working = () => working
      const drawn = draw()
      expect(drawn.target.querySelectorAll('[data-motion="shimmer"]')).toHaveLength(working ? 1 : 0)
      void drawn.close()
    }
  }
  panel.turns = []
})
test('an unread chat open in the window in focus is read; with the window away, not', () => {
  panel.turns = []
  ;(panel as { head: unknown }).head = { id: 'c1', parent: null, kept: true }
  panel.unread = new Set(['c1'])
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  const away = draw()
  expect(panel.saw).not.toHaveBeenCalled()
  focus.mockReturnValue(true)
  window.dispatchEvent(new Event('focus'))
  flushSync()
  expect(panel.saw).toHaveBeenCalledWith('c1')
  void away.close()
  focus.mockRestore()
  ;(panel as { head: unknown }).head = null
  panel.unread = new Set()
})
test('the home’s rows say unread and their state to a screen reader', () => {
  panel.turns = []
  panel.heads = [listed('a', 1, { title: 'Serie 6' }), listed('b', 1, { title: 'Garden', state: 'running' })]
  panel.unread = new Set(['a'])
  panel.running = ['b']
  const shown = draw()
  const names = [...shown.target.querySelectorAll('.recent .row')].map((one) => one.getAttribute('aria-label'))
  expect(names).toEqual(['Serie 6, unread, done', 'Garden, working'])
  expect(shown.target.querySelectorAll('.recent .unread')).toHaveLength(1)
  void shown.close()
  panel.heads = []
  panel.unread = new Set()
  panel.running = []
})
test('Show all shows the rest in place, and no archived chat', () => {
  panel.turns = []
  panel.heads = [
    ...['one', 'two', 'three', 'four', 'five'].map((title, at) => listed(title, 10 - at)),
    listed('gone', 99, { archived: true }),
  ]
  const shown = draw()
  const titles = () => [...shown.target.querySelectorAll('.recent .title')].map((one) => one.textContent)
  expect(titles()).toEqual(['one', 'two', 'three'])
  const all = shown.target.querySelector<HTMLButtonElement>('.recent .all')
  expect(all?.textContent).toContain('5')
  all?.click()
  flushSync()
  expect(titles()).toEqual(['one', 'two', 'three', 'four', 'five'])
  expect(shown.target.querySelector('.recent .all')).toBeNull()
  void shown.close()
  panel.heads = []
})
test('Show all over a thousand chats draws the rows in sight, not every one', () => {
  panel.turns = []
  panel.heads = Array.from({ length: 1000 }, (_, at) => listed(`c${at}`, 1000 - at, { title: `chat ${at}` }))
  const shown = draw()
  shown.target.querySelector<HTMLButtonElement>('.recent .all')?.click()
  flushSync()
  const drawn = shown.target.querySelectorAll('.recent .item')
  expect(drawn.length).toBeGreaterThan(3)
  expect(drawn.length).toBeLessThan(60)
  expect(drawn[0]?.querySelector('.title')?.textContent).toBe('chat 0')
  void shown.close()
  panel.heads = []
})
test('a long chat draws its last turns first and earlier ones as it is scrolled up', async () => {
  panel.turns = Array.from({ length: 100 }, (_, at) => you(`u${at}`, `question ${at}`, [], at))
  const shown = draw()
  const said = () => [...shown.target.querySelectorAll('.said .bubble')].map((one) => one.textContent)
  expect(said()).toHaveLength(40)
  expect(said().at(-1)).toBe('question 99')
  const talk = shown.target.querySelector<HTMLElement>('.talk')
  talk?.dispatchEvent(new Event('scroll'))
  flushSync()
  await Promise.resolve()
  expect(said()).toHaveLength(60)
  expect(said()[0]).toBe('question 40')
  void shown.close()
  panel.turns = []
})
test('an AI panel with no chats shows the mascot and a short line, and none once there are chats (#2591)', () => {
  panel.turns = []
  panel.heads = []
  const empty = draw()
  expect(empty.target.querySelector('.nothing .empty-text')?.textContent.trim()).toBe('No chats yet.')
  expect(empty.target.querySelector('.nothing .mascot')).not.toBeNull()
  void empty.close()
  panel.heads = [listed('a', 1, { title: 'Serie 6' })]
  const some = draw()
  expect(some.target.querySelector('.nothing')).toBeNull()
  void some.close()
  panel.heads = []
})
test('with several questions waiting, only the newest shows the keys, the one the keys answer (lxorb/orden-issues#2168)', () => {
  const asking = (id: string) => ({
    kind: 'tool',
    id,
    verb: 'files',
    args: {},
    state: 'asking',
    result: { text: '', images: [], error: false, approval: id },
  })
  panel.turns = [
    you('u5', 'tidy up'),
    { id: 'm5', role: 'model', at: 2, parts: [asking('first')] },
    you('u6', 'and this'),
    { id: 'm6', role: 'model', at: 3, parts: [asking('second'), asking('newest')] },
  ]
  const drawn = draw()
  const cards = [...drawn.target.querySelectorAll('.approval')]
  expect(cards).toHaveLength(3)
  expect(cards.map((one) => one.querySelectorAll('.orden-keys').length)).toEqual([0, 0, 2])
  void drawn.close()
})
