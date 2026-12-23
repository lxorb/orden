import { flushSync } from 'svelte'
import { SvelteMap } from 'svelte/reactivity'
import { expect, test, vi } from 'vitest'
import { draw, model } from '../test/stage.svelte'

const drawing = vi.hoisted(() => ({ count: 0 }))
vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
vi.mock('./drawn', async (importOriginal) => {
  const real = await importOriginal<typeof import('./drawn')>()
  return {
    ...real,
    answerHtml: (...args: Parameters<typeof real.answerHtml>) => {
      drawing.count++
      return real.answerHtml(...args)
    },
  }
})
const { workspace } = await import('../../workspace/src/api')
const Reply = (await import('./Reply.svelte')).default
test('an answer is not drawn again when another tab comes to the front', () => {
  const front = new SvelteMap([['tab', { id: 'a', path: '/n/Work/Herons.md' }]])
  Object.defineProperty(workspace, 'panelTab', { configurable: true, get: () => front.get('tab') })
  const turn = model('t1', { kind: 'text', text: 'See [[Kestrels]] and **this**.' })
  const { texts } = draw(Reply, { turn, sources: [], last: true, live: false })
  expect(texts('.words strong')).toEqual(['this'])
  const drawn = drawing.count
  front.set('tab', { id: 'b', path: '/n/Work/Hovering.md' })
  flushSync()
  expect(drawing.count).toBe(drawn)
})
