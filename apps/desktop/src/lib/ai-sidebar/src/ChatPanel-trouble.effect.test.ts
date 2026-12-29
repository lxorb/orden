import { flushSync } from 'svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { ai } from '../../ai-providers/src/api'
import { runEntry, shortcuts } from '../../shortcuts/src/api'
import { agentMarks } from '../../workspace/src/api'
import { draw, panel, press } from '../test/stage.svelte'
import { loadChatPanel } from './api'

const world = vi.hoisted(() => ({ broken: false }))
vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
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
const TROUBLE = ['The AI panel could not open.']
test('an AI panel that breaks while drawing says so and offers to try again, instead of going blank (#2591)', () => {
  world.broken = true
  const { target, texts } = draw(ChatPanel)
  expect(texts('.trouble p')).toEqual(TROUBLE)
  world.broken = false
  target.querySelector<HTMLButtonElement>('.trouble button')?.click()
  flushSync()
  expect(target.querySelector('.trouble')).toBeNull()
})
describe('the approve and deny keys answer only the chat drawn where they are pressed (lxorb/orden-issues#2161)', () => {
  const answered: [string, boolean][] = []
  const allow = (at: Element | null) => {
    answered.length = 0
    press(at, 'j', { altKey: true })
    return [...answered]
  }
  beforeEach(async () => {
    const { crateAnswers, side } = await import('../../ai-chat/src/late')
    vi.spyOn(crateAnswers, 'answer').mockImplementation(async (id, yes) => {
      answered.push([id, yes])
      return true
    })
    vi.spyOn(ai, 'providerFor').mockReturnValue({} as never)
    side.open = true
    side.of = 'main'
    shortcuts.set('ai.approve', 'Alt-j')
    panel.head = { id: 'main', kept: true, title: 'Main chat' }
    agentMarks.asks = [{ id: 'main-asks', thread: 'main', summary: 'Edit Herons' }]
  })
  test('in the panel the keys answer its chat, and in the side chat drawn inside it they answer nothing of the panel', () => {
    const { target } = draw(ChatPanel)
    expect(allow(target.querySelector('.main-field'))).toEqual([['main-asks', true]])
    const sideField = target.querySelector('[aria-label="Side question"]')
    expect(sideField).not.toBeNull()
    expect(allow(sideField)).toEqual([])
  })
  test('a tab still opening its own chat neither draws nor answers the chat another panel shows', async () => {
    const opens: (() => void)[] = []
    panel.openThread.mockReturnValue(new Promise<void>((done) => opens.push(done)))
    const tab = { id: 'tab-1', paneId: 'pane-1', address: 'its-own', name: 'Its own chat' }
    const { target } = draw(ChatPanel, { tab, wide: true })
    target.querySelector('.ask')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    flushSync()
    expect(panel.openThread).toHaveBeenCalledWith('its-own', false)
    expect(target.textContent).not.toContain('Main chat')
    expect(target.querySelector('.main-field')).toBeNull()
    expect(allow(target.querySelector('.ask'))).toEqual([])
    for (const open of opens) open()
    await settle()
  })
})
test('a tab whose chat was still opening when another was chosen keeps it, and lets go only of a chat that is gone', async () => {
  panel.newThread.mockImplementation(() => (panel.head = null))
  const opened = async (found: object | null, host: string) => {
    panel.threadOf = () => found
    panel.head = { id: 'main', kept: true, title: 'Main chat' }
    const tab = { id: 'tab-1', paneId: 'pane-1', address: 'its-own', name: 'Its own chat' }
    const { target, close } = draw(ChatPanel, { tab, wide: true })
    target.querySelector('.ask')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    panel.host = host
    await new Promise((done) => setTimeout(done))
    flushSync()
    close()
    return tab
  }
  expect((await opened({}, 'tab-2')).address).toBe('its-own')
  expect((await opened({}, 'tab-1')).address).toBe('main')
  expect(panel.newThread).not.toHaveBeenCalled()
  await opened(null, 'tab-1')
  expect(panel.newThread).toHaveBeenCalledOnce()
})
test('chat tabs flipped faster than their chats open each keep their own', async () => {
  let latest = 0
  const opens: (() => void)[] = []
  panel.openThread.mockImplementation((id: string) => {
    const choice = ++latest
    return new Promise<void>((done) =>
      opens.push(() => {
        if (choice === latest) panel.head = { id, kept: true, title: id }
        done()
      }),
    )
  })
  panel.threadOf = () => ({})
  panel.head = { id: 'one', kept: true, title: 'one' }
  const [one, two] = ['one', 'two'].map((id) => {
    const tab = { id: `tab-${id}`, paneId: 'pane-1', address: id, name: id }
    const { target } = draw(ChatPanel, { tab, wide: true })
    const press = () => target.querySelector('.ask')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    return { tab, press }
  })
  one?.press()
  two?.press()
  one?.press()
  for (const open of opens) open()
  await settle()
  expect([one?.tab.address, two?.tab.address, panel.head.id]).toEqual(['one', 'two', 'one'])
})
test('a tab too narrow for its list of chats opens it over the chat, and leaves the list of a wide tab as it was (lxorb/orden-issues#3388)', () => {
  const room = vi.spyOn(Element.prototype, 'clientWidth', 'get')
  panel.heads = [{ id: 'main', title: 'Main chat', updated: 1, state: 'done', provider: 'p', model: 'm', kept: true }]
  const at = (width: number) => {
    room.mockReturnValue(width)
    const { target, button } = draw(ChatPanel, { tab: { id: 'tab-1', paneId: 'pane-1', name: 'New chat' }, wide: true })
    const seen = () => [!!target.querySelector('.shelf'), target.querySelector<HTMLElement>('.ask > .main')?.inert]
    const click = (one: HTMLElement | null | undefined) => {
      one?.click()
      flushSync()
      return seen()
    }
    return { target, button, seen, click }
  }
  const narrow = at(320)
  expect(narrow.seen()).toEqual([false, false])
  expect(narrow.click(narrow.button('Chats'))).toEqual([true, true])
  expect(narrow.click(narrow.target.querySelector<HTMLElement>('.shelf [role=option]'))[1]).toBe(false)
  expect(panel.openThread).toHaveBeenCalledWith('main')
  expect(at(900).seen()).toEqual([true, false])
  room.mockRestore()
})
test('Ask pressed again in the panel lists its chats, also once a chat tab came and went', () => {
  const { target } = draw(ChatPanel)
  draw(ChatPanel, { tab: { id: 'tab-1', paneId: 'pane-1', name: 'New chat' }, wide: true }).close()
  target.querySelector<HTMLElement>('.main-field')?.focus()
  runEntry('app.ask', { palette: () => undefined, fullscreen: () => undefined })
  expect(panel.showThreads).toHaveBeenCalledOnce()
})
