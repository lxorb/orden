import { flushSync } from 'svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { draw, panel } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
vi.mock('../../gates/src/api', async (actual) => ({
  ...(await actual<typeof import('../../gates/src/api')>()),
  opencodeOn: () => true,
}))
vi.mock('../../opencode-client/src/api', async (actual) => ({
  ...(await actual<typeof import('../../opencode-client/src/api')>()),
  opencode: { providers: () => Promise.resolve({ all: [], connected: [], default: {} }) },
}))
const { keeping } = await import('../../opencode-client/src/api')
const ModelPicker = (await import('./ModelPicker.svelte')).default
const row = (id: string, name: string, more: object = {}) => ({
  id: `opencode/${id}`,
  name,
  window: 200000,
  efforts: ['auto'],
  images: false,
  fast: false,
  ...more,
})
const SONNET = row('claude-sonnet-5', 'Claude Sonnet 5')
const BEAM = row('beam-free', 'Beam Free')
const PICKLE = row('big-pickle', 'Big Pickle', { keeps: 'May be used to improve the model.' })
const TIDEPOOL = row('tidepool-alpha-free', 'Tidepool Alpha Free', { keeps: 'Kept and used to improve the model.' })
beforeEach(() => {
  localStorage.clear()
  window.dispatchEvent(new StorageEvent('storage', { key: null }))
})
function picker(shown: boolean, model = SONNET) {
  keeping.show(shown)
  panel.popover = 'model'
  panel.head = { id: 'c1', model: model.id, effort: 'auto' }
  panel.model = model
  panel.models = { p: [SONNET, BEAM, PICKLE, TIDEPOOL] }
  const { target, texts, button } = draw(ModelPicker)
  const rowOf = (name: string) =>
    [...target.querySelectorAll<HTMLElement>('.model')].find((one) => one.textContent.includes(name))
  const press = (one: HTMLElement | undefined) => {
    one?.click()
    flushSync()
  }
  return { target, texts, button, rowOf, press, names: () => texts('.model .orden-row-label') }
}
describe('models that may keep or train on your data (lxorb/orden-issues#1868)', () => {
  test('are hidden while the switch is off, but the one a chat is already on, which the composer marks', () => {
    const { target, names } = picker(false)
    expect(names()).toEqual(['Claude Sonnet 5', 'Beam Free'])
    expect(target.querySelector('.kept-line, .kept')).toBeNull()
    const on = picker(false, PICKLE)
    expect(on.names()).toEqual(['Claude Sonnet 5', 'Beam Free', 'Big Pickle'])
    expect(on.target.querySelector('.chip .kept')?.getAttribute('title')).toBe(
      'May be used to improve the model. OpenCode Zen terms, 29 November 2026.',
    )
  })
  test('show below the others under a divider once allowed, each with the eye and its policy', () => {
    const { target, names, texts, rowOf } = picker(true)
    expect(names()).toEqual(['Claude Sonnet 5', 'Beam Free', 'Big Pickle', 'Tidepool Alpha Free'])
    expect(texts('.kept-line')).toEqual(['May keep or train on your data'])
    expect(target.querySelector('.kept-line')?.nextElementSibling).toBe(rowOf('Big Pickle'))
    expect(rowOf('Beam Free')?.querySelector('.kept')).toBeNull()
    expect(rowOf('Tidepool')?.querySelector('.kept svg')).not.toBeNull()
    expect(rowOf('Tidepool')?.title).toBe('Kept and used to improve the model. OpenCode Zen terms, 29 November 2026.')
  })
  test('ask before the first pick of each, and only Got it switches', () => {
    const { target, texts, button, rowOf, press } = picker(true)
    press(rowOf('Big Pickle'))
    press(button('Pick another model'))
    expect(panel.popover).toBe('model')
    expect(keeping.seen).toEqual([])
    press(rowOf('Tidepool'))
    expect(panel.chooseModel).not.toHaveBeenCalled()
    expect(texts('.notice strong')).toEqual(['Tidepool Alpha Free may keep what you send'])
    expect(target.querySelector('.notice')?.textContent).toContain('Kept and used to improve the model.')
    press(button('Got it'))
    expect(panel.chooseModel).toHaveBeenCalledWith('p', TIDEPOOL.id)
    expect(keeping.seen).toEqual([TIDEPOOL.id])
    panel.popover = 'model'
    flushSync()
    press(rowOf('Tidepool'))
    expect(panel.chooseModel).toHaveBeenCalledTimes(2)
  })
  test('ask in the chat it was picked in, not in the one opened meanwhile', () => {
    const { button, rowOf, press } = picker(true)
    const first = panel.head
    press(rowOf('Tidepool'))
    panel.head = { id: 'c2', model: SONNET.id, effort: 'auto' }
    press(button('Got it'))
    expect(panel.chooseModel).not.toHaveBeenCalled()
    panel.head = first
    flushSync()
    press(button('Got it'))
    expect(panel.chooseModel).toHaveBeenCalledWith('p', TIDEPOOL.id)
  })
})
