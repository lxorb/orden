import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

const part = (id: string, more: object) => ({
  kind: 'tool',
  id,
  verb: 'edit_note',
  args: {},
  state: 'asking',
  result: { text: '', images: [], error: false, approval: id, ...more },
})
const questions = [{ question: 'Which nest?', header: '', options: [] }]
const panel = vi.hoisted(() => ({
  every: [{ id: 'h1', title: 'Nests', space: 'work' }],
  threadOf: (_id: string) => null,
  running: [],
  states: new Map([['h1', 'needs-input']]),
  watched: {},
  left: 0,
  peek: () => () => panel.left++,
}))
vi.mock('../../ai-chat/src/store/chat.svelte', () => ({ chat: panel }))
const HelperAsks = (await import('./HelperAsks.svelte')).default
test('what a helper asks stands in the chat that waits for it, under the helper’s name (lxorb/orden-issues#2026)', () => {
  panel.watched = {
    h1: [{ parts: [part('ask_1', { questions }), part('q1', { asks: 'Edit Herons' }), { kind: 'text', text: 'x' }] }],
  }
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(HelperAsks, { target, props: { id: 'h1' } })
  flushSync()
  for (const words of ['Nests', 'Which nest?', 'Edit Herons', 'Approve']) expect(target.textContent).toContain(words)
  expect(target.querySelector('kbd')).toBeNull()
  void unmount(shown)
  flushSync()
  expect(panel.left).toBe(1)
})
