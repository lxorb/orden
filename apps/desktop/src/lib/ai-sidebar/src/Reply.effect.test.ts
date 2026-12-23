import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { idle } from '../../../../test/effects/settle'
import { draw, model } from '../test/stage.svelte'

let land: () => void = () => undefined
const landed = new Promise<void>((resolve) => (land = resolve))
vi.mock('../../../../../../packages/markdown/src/maths', async (actual) => {
  await landed
  return actual()
})
vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
const engines = await import('@orden/markdown/engines')
const Reply = (await import('./Reply.svelte')).default
test('a formula already drawn is drawn again once its engine lands, and never as TeX', async () => {
  const turn = model('t1', { kind: 'text', text: 'So \\(x^2\\) and\n\n\\[\n\\frac{1}{2}\n\\]\n\nand **bold**.' })
  const { target } = draw(Reply, { turn, sources: [], last: true, live: false })
  const words = target.querySelector('.words')
  expect(words?.querySelector('strong')?.textContent).toBe('bold')
  expect(words?.textContent).not.toMatch(/\\[([]/)
  expect(words?.querySelectorAll('.math-inline, .math-block')).toHaveLength(2)
  await idle(300)
  expect(engines.mathsEngine()).toBeNull()
  expect(words?.classList.contains('waiting')).toBe(true)
  land()
  await vi.waitFor(
    () => {
      flushSync()
      expect(words?.querySelector('.math-inline .katex')).not.toBeNull()
    },
    { timeout: 20000 },
  )
  expect(words?.querySelector('.math-block .katex-display')).not.toBeNull()
  expect(words?.classList.contains('waiting')).toBe(false)
})
