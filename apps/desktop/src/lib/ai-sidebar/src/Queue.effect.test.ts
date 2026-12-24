import { flushSync } from 'svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import { draw, panel, press } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
const Queue = (await import('./Queue.svelte')).default
const one = (id: string) => ({ id, text: `words ${id}`, chips: [] as object[] })
beforeEach(() => {
  panel.busy = true
})
test('queued messages say how many they are and what they wait for (lxorb/orden-issues#1818)', () => {
  const { texts } = draw(Queue)
  const heading = () => texts('.heading').join()
  expect(heading()).toBe('')
  panel.queue = [one('a')]
  flushSync()
  expect(heading()).toBe('Queued, sends after this reply')
  panel.queue = [one('a'), one('b'), one('c')]
  flushSync()
  expect(heading()).toBe('3 queued, sent in order after this reply')
  expect(texts('.queued .bubble')).toEqual(['words a', 'words b', 'words c'])
  Object.assign(panel, { holding: { id: 'a', text: 'words a' }, busy: false })
  flushSync()
  expect(heading()).toBe('3 queued, sends when you save')
})
test('a click on a queued bubble edits it in place; Save keeps it where it stands, Escape lets it be (lxorb/orden-issues#1818)', () => {
  panel.queue = [one('a'), one('b')]
  const { target, button } = draw(Queue)
  target.querySelectorAll<HTMLButtonElement>('.queued .bubble')[1]?.click()
  expect(panel.holdQueued).toHaveBeenCalledWith('b')
  panel.holding = { id: 'b', text: 'words b' }
  flushSync()
  const field = target.querySelector<HTMLTextAreaElement>('.queued.editing textarea')
  expect(field?.value).toBe('words b')
  press(field, 'Escape')
  expect(panel.letQueuedGo).toHaveBeenCalled()
  expect(panel.changeQueued).not.toHaveBeenCalled()
  button('Save')?.click()
  expect(panel.changeQueued).toHaveBeenCalledWith('b', 'words b')
})
test('only words are offered to a running answer, and only where it takes them (lxorb/orden-issues#1742)', () => {
  const picture = { id: 'p', label: 'heron.png', image: { mime: 'image/png', data: 'iVBORw0KGgo=' } }
  panel.queue = [one('q')]
  const { target, button } = draw(Queue)
  const steer = () => button('Send into the running answer')
  expect(steer()).toBeUndefined()
  panel.canSteer = true
  flushSync()
  steer()?.click()
  expect(panel.steerQueued).toHaveBeenCalledWith('q')
  panel.queue = [{ id: 'q', text: '', chips: [picture] }]
  flushSync()
  expect(target.querySelector('.queued .shot')?.getAttribute('aria-label')).toBe('heron.png')
  expect(target.querySelector('.queued .bubble')).toBeNull()
  expect(button('Remove')).toBeDefined()
  expect(steer()).toBeUndefined()
  panel.queue = [{ ...one('q'), chips: [{ kind: 'file', id: 'Herons.md', label: 'Herons.md' }] }]
  flushSync()
  expect(steer()).toBeUndefined()
})
test('a queued message dragged is the one that lands though the first was sent meanwhile', () => {
  panel.queue = ['a', 'b', 'c', 'd'].map(one)
  const { target } = draw(Queue)
  const row = (id: string) =>
    [...target.querySelectorAll('.queued')].find((each) => each.textContent.includes(`words ${id}`))
  row('c')?.dispatchEvent(new Event('dragstart', { bubbles: true }))
  panel.queue = panel.queue.slice(1)
  flushSync()
  row('b')?.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }))
  expect(panel.moveQueued.mock.calls).toEqual([[1, 0]])
})
