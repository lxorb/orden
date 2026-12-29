import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { draw, panel } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
const Spawned = (await import('./Spawned.svelte')).default
test('the helpers of an answer each open their chat, say which waits for the reader, and past three wait behind Show all (lxorb/orden-issues#1743)', () => {
  panel.every = ['one', 'two', 'three', 'four'].map((id) => ({ id, title: id }))
  panel.states = new Map([
    ['one', 'running'],
    ['two', 'needs-input'],
    ['three', 'interrupted'],
  ])
  const { target, texts } = draw(Spawned, { threads: ['one', 'gone', 'two', 'three', 'four'] })
  expect(texts('title')).toEqual(['Needs input'])
  expect(target.querySelectorAll('.dot')).toHaveLength(1)
  const names = () => texts('.orden-row-label')
  expect(names()).toEqual(['one', 'two', 'three', 'Show all'])
  target.querySelector('button')?.click()
  expect(panel.openThread).toHaveBeenCalledWith('one')
  ;[...target.querySelectorAll('button')].at(-1)?.click()
  flushSync()
  expect(names()).toEqual(['one', 'two', 'three', 'four'])
})
