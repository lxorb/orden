import { flushSync } from 'svelte'
import { SvelteMap } from 'svelte/reactivity'
import { expect, test, vi } from 'vitest'
import { draw, model } from '../test/stage.svelte'

const drawing = vi.hoisted(() => ({ count: 0 }))
vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
vi.mock('./drawn', async (importOriginal) => {
  const real = await importOriginal<typeof import('./drawn')>()
  return {
    answerHtml: (...args: Parameters<typeof real.answerHtml>) => {
      drawing.count++
      return real.answerHtml(...args)
    },
  }
})
const { workspace } = await import('../../workspace/src/api')
const Reply = (await import('./Reply.svelte')).default
test('an answer is not drawn again when another tab comes to the front', () => {
  const tab = (id: string, path: string) => ({ id, path, note: { path } })
  const front = new SvelteMap([['tab', tab('a', '/n/Work/Herons.md')]])
  Object.defineProperty(workspace, 'panelTab', { configurable: true, get: () => front.get('tab') })
  const turn = model('t1', { kind: 'text', text: 'See [[Kestrels]] and **this**.' })
  const { texts } = draw(Reply, { turn, sources: [], last: true, live: false })
  expect(texts('.words strong')).toEqual(['this'])
  const drawn = drawing.count
  front.set('tab', tab('b', '/n/Work/Hovering.md'))
  flushSync()
  expect(drawing.count).toBe(drawn)
})
test('a press on a source asks for its line in the note it names, not in the note in front', async () => {
  vi.spyOn(workspace, 'open').mockResolvedValue(undefined)
  const { target } = draw(Reply, {
    turn: model('t2', { kind: 'text', text: 'They hover [1].' }),
    sources: [{ path: 'Hovering.md', name: 'Hovering', line: 7 }],
    last: true,
    live: false,
  })
  target.querySelector<HTMLButtonElement>('button.source')?.click()
  await vi.waitFor(() => expect(workspace.goto).toEqual({ path: '/n/Work/Hovering.md', line: 7 }))
})
