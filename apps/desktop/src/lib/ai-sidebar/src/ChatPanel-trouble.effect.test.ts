import { flushSync } from 'svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { sidebarParts } from '../../ai-chat/src/api'
import { ai } from '../../ai-providers/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { draw, model, panel, press } from '../test/stage.svelte'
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
    const { crateAnswers, side } = await sidebarParts()
    vi.spyOn(crateAnswers, 'answer').mockImplementation(async (id, yes) => {
      answered.push([id, yes])
      return true
    })
    vi.spyOn(ai, 'providerFor').mockReturnValue({} as never)
    side.open = true
    side.of = 'main'
    shortcuts.set('ai.approve', 'Alt-j')
    panel.head = { id: 'main', kept: true, title: 'Main chat' }
    panel.turns = [
      model('main-turn', { kind: 'tool', id: 'main-asks', state: 'asking', result: { approval: 'main-asks' } }),
    ]
  })
  test('in the panel the keys answer its chat, and in the side chat drawn inside it they answer nothing of the panel', () => {
    const { target } = draw(ChatPanel)
    expect(allow(target.querySelector('.main-field'))).toEqual([['main-asks', true]])
    const sideField = target.querySelector('[aria-label="Side question"]')
    expect(sideField).not.toBeNull()
    expect(allow(sideField)).toEqual([])
  })
  test('a tab still opening its own chat neither draws nor answers the chat another panel shows', () => {
    panel.openThread.mockReturnValue(new Promise(() => undefined))
    const tab = { id: 'tab-1', paneId: 'pane-1', address: 'its-own', name: 'Its own chat' }
    const { target } = draw(ChatPanel, { tab, wide: true })
    target.querySelector('.ask')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    flushSync()
    expect(panel.openThread).toHaveBeenCalledWith('its-own', false)
    expect(target.textContent).not.toContain('Main chat')
    expect(target.querySelector('.main-field')).toBeNull()
    expect(allow(target.querySelector('.ask'))).toEqual([])
  })
})
test('the AI panel that cannot load at all opens as the same line (#2591)', async () => {
  vi.doMock('./ChatPanel.svelte', () => Promise.reject(new Error('the panel did not load')))
  vi.resetModules()
  const { loadChatPanel: again } = await import('./api')
  const svelte = await import('svelte')
  const target = document.createElement('div')
  svelte.mount((await again()).default, { target, props: {} })
  svelte.flushSync()
  expect(target.querySelector('.trouble p')?.textContent.trim()).toBe(TROUBLE[0])
  vi.doUnmock('./ChatPanel.svelte')
})
