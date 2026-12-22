import { flushSync, mount, unmount } from 'svelte'
import { fromStore, writable } from 'svelte/store'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const panel = vi.hoisted(() => ({
  queue: [] as { id: string; text: string; chips: { id: string; label: string; image?: object }[] }[],
  busy: true,
  canSteer: false,
  holding: null as string | null,
  holdQueued: vi.fn((id: string) => (panel.holding = id)),
  changeQueued: vi.fn(),
  letQueuedGo: vi.fn(),
  unqueue: vi.fn(),
  steerQueued: vi.fn(),
  moveQueued: vi.fn(),
}))
vi.mock('../../ai-chat/src/store/chat.svelte', () => ({ chat: panel }))
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.scrollIntoView = () => undefined
const Queue = (await import('./Queue.svelte')).default
const one = (id: string, text: string) => ({ id, text, chips: [] })
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(() => {
  Object.assign(panel, { queue: [], busy: true, canSteer: false, holding: null })
  for (const each of [panel.holdQueued, panel.changeQueued, panel.letQueuedGo, panel.unqueue]) each.mockClear()
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  close = undefined
  target.remove()
})
function draw() {
  const shown = mount(Queue, { target })
  close = () => void unmount(shown)
  flushSync()
}
const heading = () => target.querySelector('.heading')?.textContent.trim()
test('a queued message shows in the chat as a bubble that says it sends after the reply (lxorb/orden-issues#1818)', () => {
  panel.queue = [one('q', 'and shorter')]
  draw()
  expect(heading()).toBe('Queued, sends after this reply')
  expect(target.querySelector('.queued .bubble')?.textContent.trim()).toBe('and shorter')
  expect(target.querySelector('[aria-label="Send into the running answer"]')).toBeNull()
})
test('several queued messages say how many and that they go in order (lxorb/orden-issues#1818)', () => {
  panel.queue = [one('a', 'first'), one('b', 'second'), one('c', 'third')]
  draw()
  expect(heading()).toBe('3 queued, sent in order after this reply')
  expect([...target.querySelectorAll('.queued .bubble')].map((each) => each.textContent.trim())).toEqual([
    'first',
    'second',
    'third',
  ])
})
test('nothing queued draws nothing', () => {
  draw()
  expect(target.querySelector('.waiting')).toBeNull()
})
test('a queued message offers to go into the running answer only where the engine takes words', () => {
  panel.queue = [one('q', 'and shorter')]
  panel.canSteer = true
  draw()
  target.querySelector<HTMLButtonElement>('[aria-label="Send into the running answer"]')?.click()
  expect(panel.steerQueued).toHaveBeenCalledWith('q')
})
test('a click on a queued bubble edits it in place and saves it where it stands (lxorb/orden-issues#1818)', () => {
  panel.queue = [one('a', 'first'), one('b', 'second')]
  draw()
  target.querySelectorAll<HTMLButtonElement>('.queued .bubble')[1]?.click()
  expect(panel.holdQueued).toHaveBeenCalledWith('b')
  close?.()
  draw()
  const field = target.querySelector<HTMLTextAreaElement>('.queued.editing textarea')
  expect(field?.value).toBe('second')
  const save = [...target.querySelectorAll<HTMLButtonElement>('.queued.editing button')].find(
    (each) => each.textContent.trim() === 'Save',
  )
  save?.click()
  expect(panel.changeQueued).toHaveBeenCalledWith('b', 'second')
})
test('Escape in a queued message being edited lets it go unchanged', () => {
  panel.queue = [one('a', 'first')]
  panel.holding = 'a'
  draw()
  target
    .querySelector('.queued.editing textarea')
    ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(panel.letQueuedGo).toHaveBeenCalled()
  expect(panel.changeQueued).not.toHaveBeenCalled()
})
test('a queued message held for an edit after the reply ended says it waits for the save', () => {
  panel.queue = [one('a', 'first')]
  panel.holding = 'a'
  panel.busy = false
  draw()
  expect(heading()).toBe('Queued, sends when you save')
})
test('Remove takes a queued message out', () => {
  panel.queue = [one('a', 'first')]
  draw()
  target.querySelector<HTMLButtonElement>('.queued [aria-label="Remove"]')?.click()
  expect(panel.unqueue).toHaveBeenCalledWith('a')
})
test('a queued picture is shown, with no empty bubble, and is not offered to the running answer, which takes only words (lxorb/orden-issues#1742)', () => {
  panel.canSteer = true
  const chips = [{ id: 'p', label: 'heron.png', image: { mime: 'image/png', data: 'iVBORw0KGgo=' } }]
  panel.queue = [{ id: 'q', text: '', chips }]
  draw()
  expect(target.querySelector('.queued .shot')?.getAttribute('aria-label')).toBe('heron.png')
  expect(target.querySelector('.queued .bubble')).toBeNull()
  expect(target.querySelector('[aria-label="Remove"]')).not.toBeNull()
  expect(target.querySelector('[aria-label="Send into the running answer"]')).toBeNull()
})
test('a queued message dragged is the one that lands though the first was sent meanwhile', () => {
  const all = ['a', 'b', 'c', 'd'].map((id) => one(id, id))
  const store = writable(all)
  const read = fromStore(store)
  Object.defineProperty(panel, 'queue', { get: () => read.current })
  draw()
  const row = (text: string) => [...target.querySelectorAll('.queued')].find((each) => each.textContent.includes(text))
  row('c')?.dispatchEvent(new Event('dragstart', { bubbles: true }))
  store.set(all.slice(1))
  flushSync()
  row('b')?.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }))
  expect(panel.moveQueued.mock.calls).toEqual([[1, 0]])
})
