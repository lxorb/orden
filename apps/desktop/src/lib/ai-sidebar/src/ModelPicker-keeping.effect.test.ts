import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const row = (id: string, name: string, keeps?: string) => ({
  id,
  name,
  window: 200000,
  efforts: ['auto'],
  images: false,
  fast: false,
  ...(keeps ? { keeps } : {}),
})
const SONNET = row('opencode/claude-sonnet-5', 'Claude Sonnet 5')
const BEAM = row('opencode/beam-free', 'Beam Free')
const PICKLE = row('opencode/big-pickle', 'Big Pickle', 'May be used to improve the model.')
const TIDEPOOL = row('opencode/tidepool-alpha-free', 'Tidepool Alpha Free', 'Kept and used to improve the model.')
const panel = vi.hoisted(() => ({
  popover: null as string | null,
  host: 'side',
  head: { id: 'c1', model: 'opencode/claude-sonnet-5', effort: 'auto' },
  provider: { id: 'p', kind: 'compatible', model: 'm', name: 'Fake' },
  model: null as object | null,
  models: { p: [] as unknown[] },
  focus: vi.fn(),
  loadModels: vi.fn(() => Promise.resolve()),
  chooseModel: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('../../ai-chat/src/store/chat.svelte', () => ({ chat: panel }))
vi.mock('../../gates/src/api', async (actual) => ({
  ...(await actual<typeof import('../../gates/src/api')>()),
  opencodeOn: () => true,
}))
vi.mock('../../opencode-client/src/api', async (actual) => ({
  ...(await actual<typeof import('../../opencode-client/src/api')>()),
  opencode: { providers: () => Promise.resolve({ all: [], connected: [], default: {} }) },
}))
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
const { keeping } = await import('../../opencode-client/src/api')
const ModelPicker = (await import('./ModelPicker.svelte')).default
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(() => {
  localStorage.clear()
  window.dispatchEvent(new StorageEvent('storage', { key: null }))
  keeping.show(false)
  panel.popover = 'model'
  panel.head.model = SONNET.id
  panel.model = SONNET
  panel.models.p = [SONNET, BEAM, PICKLE, TIDEPOOL]
  panel.chooseModel.mockClear()
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  close = undefined
  target.remove()
})
function drawn() {
  const shown = mount(ModelPicker, { target })
  close = () => void unmount(shown)
  flushSync()
}
const names = () => [...target.querySelectorAll('.model .orden-row-label')].map((one) => one.textContent.trim())
const rowOf = (name: string) =>
  [...target.querySelectorAll<HTMLButtonElement>('.model')].find(
    (one) => one.querySelector('.orden-row-label')?.textContent.trim() === name,
  )
const buttonNamed = (name: string) =>
  [...target.querySelectorAll<HTMLButtonElement>('.notice button')].find((one) => one.textContent.trim() === name)
describe('models that may keep or train on your data (lxorb/orden-issues#1868)', () => {
  test('are hidden while the switch is off, the zero-retention and no-training ones stay', () => {
    drawn()
    expect(names()).toEqual(['Claude Sonnet 5', 'Beam Free'])
    expect(target.querySelector('.kept-line')).toBeNull()
    expect(target.querySelector('.kept')).toBeNull()
  })
  test('show below the others under a divider once allowed, each with the eye and its policy', () => {
    keeping.show(true)
    drawn()
    expect(names()).toEqual(['Claude Sonnet 5', 'Beam Free', 'Big Pickle', 'Tidepool Alpha Free'])
    expect(target.querySelector('.kept-line')?.textContent.trim()).toBe('May keep or train on your data')
    expect(target.querySelector('.kept-line')?.nextElementSibling).toBe(rowOf('Big Pickle'))
    expect(rowOf('Beam Free')?.querySelector('.kept')).toBeNull()
    expect(rowOf('Tidepool Alpha Free')?.querySelector('.kept svg')).not.toBeNull()
    expect(rowOf('Tidepool Alpha Free')?.title).toBe(
      'Kept and used to improve the model. OpenCode Zen terms, 29 November 2026.',
    )
  })
  test('the first pick of one asks once, and only Got it switches to it', () => {
    keeping.show(true)
    drawn()
    rowOf('Tidepool Alpha Free')?.click()
    flushSync()
    expect(panel.chooseModel).not.toHaveBeenCalled()
    expect(target.querySelector('.notice strong')?.textContent).toBe('Tidepool Alpha Free may keep what you send')
    expect(target.querySelector('.notice')?.textContent).toContain('Kept and used to improve the model.')
    buttonNamed('Got it')?.click()
    flushSync()
    expect(panel.chooseModel).toHaveBeenCalledWith('p', TIDEPOOL.id)
    expect(keeping.seen).toEqual([TIDEPOOL.id])
    close?.()
    panel.chooseModel.mockClear()
    panel.popover = 'model'
    drawn()
    rowOf('Tidepool Alpha Free')?.click()
    flushSync()
    expect(panel.chooseModel).toHaveBeenCalledWith('p', TIDEPOOL.id)
    expect(target.querySelector('.notice')).toBeNull()
  })
  test('Pick another model keeps the chat’s model and opens the picker again', () => {
    keeping.show(true)
    drawn()
    rowOf('Big Pickle')?.click()
    flushSync()
    buttonNamed('Pick another model')?.click()
    flushSync()
    expect(panel.chooseModel).not.toHaveBeenCalled()
    expect(panel.popover).toBe('model')
    expect(keeping.seen).toEqual([])
  })
  test('a chat already on one keeps it with the switch off, and the composer shows the eye', () => {
    panel.head.model = PICKLE.id
    panel.model = PICKLE
    drawn()
    expect(names()).toEqual(['Claude Sonnet 5', 'Beam Free', 'Big Pickle'])
    expect(target.querySelector('.chip .kept')?.getAttribute('title')).toBe(
      'May be used to improve the model. OpenCode Zen terms, 29 November 2026.',
    )
    close?.()
    panel.model = SONNET
    panel.head.model = SONNET.id
    drawn()
    expect(target.querySelector('.chip .kept')).toBeNull()
  })
})
