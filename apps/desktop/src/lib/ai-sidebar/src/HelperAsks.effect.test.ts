import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { draw, model, panel } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
const HelperAsks = (await import('./HelperAsks.svelte')).default
const part = (id: string, more: object) => ({
  kind: 'tool',
  id,
  verb: 'edit_note',
  args: {},
  state: 'asking',
  result: { text: '', images: [], error: false, approval: id, ...more },
})
test('what a helper asks stands in the chat that waits for it, under the helper’s name, and it is watched only there (lxorb/orden-issues#2026)', () => {
  const left = vi.fn()
  panel.peek = () => left
  panel.every = [{ id: 'h1', title: 'Nests' }]
  const questions = [{ question: 'Which nest?', header: '', options: [] }]
  panel.watched = { h1: [model('m', part('ask_1', { questions }), part('q1', { asks: 'Edit Herons' }))] }
  const { target, close } = draw(HelperAsks, { id: 'h1' })
  for (const words of ['Nests', 'Which nest?', 'Edit Herons', 'Approve']) expect(target.textContent).toContain(words)
  expect(target.querySelector('kbd')).toBeNull()
  close()
  flushSync()
  expect(left).toHaveBeenCalledOnce()
})
