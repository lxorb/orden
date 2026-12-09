import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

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
  working: () => false,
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
const Answer = (await import('./Answer.svelte')).default
const PartRow = (await import('./PartRow.svelte')).default
const Conversation = (await import('./Conversation.svelte')).default
const DOT = { mime: 'image/png', data: 'iVBORw0KGgo=' }
const DOT_SRC = `data:${DOT.mime};base64,${DOT.data}`
function place() {
  const target = document.createElement('div')
  document.body.append(target)
  return target
}
async function opened(): Promise<HTMLImageElement> {
  let big: HTMLImageElement | null = null
  await vi.waitFor(() => {
    big = document.querySelector<HTMLImageElement>('.orden-lightbox img')
    expect(big).not.toBeNull()
  })
  return big as unknown as HTMLImageElement
}
afterEach(() => {
  for (const one of document.querySelectorAll('.orden-lightbox')) one.remove()
  document.body.innerHTML = ''
  panel.turns = []
  ;(panel as { head: unknown }).head = null
})
describe('a picture in an AI chat opens large in the lightbox pictures in notes use (lxorb/orden-issues#2010)', () => {
  test('one the model answered with, finished or still coming', async () => {
    for (const live of [false, true]) {
      const target = place()
      const shown = mount(Answer, {
        target,
        props: { html: `<p>A heron:</p><p><img src="${DOT_SRC}" alt="A heron"></p>`, live },
      })
      flushSync()
      const small = target.querySelector<HTMLImageElement>('.words img')
      expect(small, `live ${live}`).not.toBeNull()
      small?.click()
      const big = await opened()
      expect(big.getAttribute('src')).toBe(DOT_SRC)
      expect(big.alt).toBe('A heron')
      expect(big.closest('.orden-lightbox')?.getAttribute('data-covers')).toBe('all')
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await vi.waitFor(() => expect(document.querySelector('.orden-lightbox')).toBeNull())
      void unmount(shown)
      target.remove()
    }
  })
  test('one a tool gave back, shown when its step is opened', async () => {
    const target = place()
    const part = {
      kind: 'tool',
      id: 't1',
      verb: 'screenshot',
      args: {},
      state: 'ok',
      result: { text: '', images: [DOT], error: false },
    }
    const shown = mount(PartRow, { target, props: { part: part as never } })
    flushSync()
    expect(target.querySelector('.shot')).toBeNull()
    target.querySelector<HTMLElement>('button')?.click()
    flushSync()
    const shot = target.querySelector<HTMLButtonElement>('.shot')
    expect(shot?.querySelector('img')?.getAttribute('src')).toBe(DOT_SRC)
    shot?.click()
    expect((await opened()).getAttribute('src')).toBe(DOT_SRC)
    void unmount(shown)
  })
  test('one the reader sent with a message', async () => {
    panel.turns = [
      {
        id: 'u1',
        role: 'you',
        at: 1,
        parts: [],
        draft: {
          text: 'What bird?',
          attachments: [
            { label: 'heron.png', image: DOT },
            { label: 'Birds.md', text: 'x' },
          ],
        },
      },
    ]
    ;(panel as { head: unknown }).head = { id: 'c1', parent: null, kept: true }
    const target = place()
    const shown = mount(Conversation, { target, props: { ready: true } })
    flushSync()
    const went = target.querySelector('.attached')
    expect([...(went?.querySelectorAll('span') ?? [])].map((one) => one.textContent)).toEqual(['Birds'])
    const shot = went?.querySelector<HTMLButtonElement>('.shot')
    expect(shot?.getAttribute('aria-label')).toBe('heron.png')
    shot?.click()
    const big = await opened()
    expect(big.getAttribute('src')).toBe(DOT_SRC)
    expect(big.alt).toBe('heron.png')
    void unmount(shown)
  })
})

function conversation(text: string, attachments: unknown[]) {
  panel.turns = [{ id: 'u1', role: 'you', at: 1, parts: [], draft: { text, attachments } }]
  ;(panel as { head: unknown }).head = { id: 'c1', parent: null, kept: true }
  const target = place()
  const shown = mount(Conversation, { target, props: { ready: true } })
  flushSync()
  return { target, close: () => void unmount(shown) }
}
describe('a message with a picture (lxorb/orden-issues#1742)', () => {
  test('sent without words is the picture alone, with no empty bubble', () => {
    const { target, close } = conversation('', [{ label: 'image.png', image: DOT }])
    expect(target.querySelectorAll('.said .shot')).toHaveLength(1)
    expect(target.querySelector('.said .bubble')).toBeNull()
    close()
  })
  test('shows the picture while it is being sent', () => {
    ;(panel as { pending: unknown }).pending = { c1: { text: '', attachments: [{ label: 'image.png', image: DOT }] } }
    const { target, close } = conversation('Herons?', [])
    expect(target.querySelector('.is-pending .shot img')?.getAttribute('src')).toBe(DOT_SRC)
    expect(target.querySelector('.is-pending .bubble')).toBeNull()
    close()
    panel.pending = {}
  })
  test('names a picture that cannot be drawn', () => {
    const { target, close } = conversation('', [{ label: 'image.png', image: DOT }])
    target.querySelector('.shot img')?.dispatchEvent(new Event('error'))
    flushSync()
    expect(target.querySelector('.shot')).toBeNull()
    expect(target.querySelector('.went span')?.textContent).toBe('image.png')
    close()
  })
})
