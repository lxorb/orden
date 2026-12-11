import { flushSync, mount, unmount } from 'svelte'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { sidebarParts } from '../../ai-chat/src/api'
import { ai } from '../../ai-providers/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { loadChatPanel } from './api'

const world = vi.hoisted(() => ({ broken: true, opened: [] as unknown[] }))
vi.mock('../../ai-chat/src/store/chat.svelte', () => ({
  chat: {
    head: { id: 'main', kept: true, title: 'Main chat' },
    host: 'side',
    listing: false,
    popover: null,
    turns: [
      {
        id: 'main-turn',
        role: 'model',
        parts: [{ kind: 'tool', id: 'main-asks', state: 'asking', result: { approval: 'main-asks' } }],
      },
    ],
    busy: false,
    pending: {},
    unread: new Set(),
    heads: [],
    listQuery: '',
    states: new Map(),
    newThread: () => undefined,
    openThread: (id: string) => new Promise(() => world.opened.push(id)),
  },
}))
vi.mock('./Conversation.svelte', () => ({
  default: (anchor: Node) => {
    if (world.broken) throw new Error('a part of the panel broke')
    const field = document.createElement('textarea')
    field.className = 'main-field'
    anchor.parentNode?.insertBefore(field, anchor)
  },
}))
vi.mock('./Composer.svelte', () => ({ default: () => undefined }))
const ChatPanel = (await loadChatPanel()).default
test('an AI panel that breaks while drawing says so with the face and offers to try again, instead of going blank (#2591)', () => {
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(ChatPanel, { target, props: {} })
  flushSync()
  expect(target.querySelector('.trouble p')?.textContent.trim()).toBe('The AI panel could not open.')
  expect(target.querySelector('.trouble .mascot')).not.toBeNull()
  world.broken = false
  target.querySelector<HTMLButtonElement>('.trouble button')?.click()
  flushSync()
  expect(target.querySelector('.trouble')).toBeNull()
  void unmount(shown)
  target.remove()
})
describe('the approve and deny keys answer only the chat drawn where they are pressed (lxorb/orden-issues#2161)', () => {
  const answered: [string, boolean][] = []
  beforeAll(async () => {
    const { crateAnswers, side } = await sidebarParts()
    vi.spyOn(crateAnswers, 'answer').mockImplementation(async (id, allow) => {
      answered.push([id, allow])
      return true
    })
    vi.spyOn(ai, 'providerFor').mockReturnValue({} as never)
    side.open = true
    side.of = 'main'
    shortcuts.set('ai.approve', 'Alt-j')
    world.broken = false
  })
  afterAll(() => {
    vi.restoreAllMocks()
    shortcuts.reset('ai.approve')
  })
  function press(at: Element | null) {
    answered.length = 0
    at?.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', altKey: true, cancelable: true, bubbles: true }))
    return [...answered]
  }
  function drawn(props: Record<string, unknown>) {
    const target = document.createElement('div')
    document.body.append(target)
    const panel = mount(ChatPanel, { target, props })
    flushSync()
    return {
      target,
      [Symbol.dispose]: () => {
        void unmount(panel)
        target.remove()
      },
    }
  }
  test('in the panel the keys answer its chat, and in the side chat drawn inside it they answer nothing of the panel', () => {
    using panel = drawn({})
    expect(press(panel.target.querySelector('.main-field'))).toEqual([['main-asks', true]])
    const sideField = panel.target.querySelector('[aria-label="Side question"]')
    expect(sideField).not.toBeNull()
    expect(press(sideField)).toEqual([])
  })
  test('a tab still opening its own chat neither draws nor answers the chat another panel shows', async () => {
    const { chat } = await sidebarParts()
    const tab = { id: 'tab-1', paneId: 'pane-1', address: 'its-own', name: 'Its own chat' }
    using panel = drawn({ tab, wide: true })
    panel.target.querySelector('.ask')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    flushSync()
    expect(world.opened).toEqual(['its-own'])
    expect(panel.target.textContent).not.toContain('Main chat')
    expect(panel.target.querySelector('.main-field')).toBeNull()
    expect(press(panel.target.querySelector('.ask'))).toEqual([])
    chat.host = 'side'
  })
})
test('the AI panel that cannot load at all opens as the same face and line (#2591)', async () => {
  vi.doMock('./ChatPanel.svelte', () => Promise.reject(new Error('the panel did not load')))
  vi.resetModules()
  const { loadChatPanel } = await import('./api')
  const svelte = await import('svelte')
  const loaded = await loadChatPanel()
  const target = document.createElement('div')
  document.body.append(target)
  const shown = svelte.mount(loaded.default as never, { target, props: {} })
  svelte.flushSync()
  expect(target.querySelector('.trouble p')?.textContent.trim()).toBe('The AI panel could not open.')
  void svelte.unmount(shown)
  target.remove()
  vi.doUnmock('./ChatPanel.svelte')
})
