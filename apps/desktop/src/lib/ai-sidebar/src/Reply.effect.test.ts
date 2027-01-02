import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { idle } from '../../../../test/effects/settle'
import { localDate } from '../../platform/src/api'
import { when } from '../../ui-controls/src/api'
import { draw, model } from '../test/stage.svelte'

let land: () => void = () => undefined
const landed = new Promise<void>((resolve) => (land = resolve))
vi.mock('../../../../../../packages/markdown/src/maths', async (actual) => {
  await landed
  return actual()
})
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
test('a notice of the limits says how much of each is left and when it starts anew', () => {
  const [later, soon] = [90, 3].map((days) => Date.now() + days * 86_400_000) as [number, number]
  const limits = [
    { minutes: 299, used: 12, resets: later },
    { minutes: 10_080, used: 100, resets: soon },
    { minutes: 10_080, name: 'Opus', used: 70, resets: null },
    { minutes: 43_200, used: 85, resets: null },
    { minutes: null, used: 50, resets: null },
  ]
  const turn = model('t2', { kind: 'notice', code: 'command', text: '', limits })
  const { target, texts } = draw(Reply, { turn, sources: [], last: true, live: false })
  const words = ['5 hours: 88% left', '1 week: 0% left', '1 week, Opus: 30% left', '30 days: 15% left', '50% left']
  const weekday = localDate(soon, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
  const anew = [`Resets ${when(later, 'medium')}`, `Resets ${weekday}`]
  expect(texts('.limit span')).toEqual([words[0], anew[0], words[1], anew[1], ...words.slice(2)])
  const meters = [...target.querySelectorAll('[role=progressbar]')]
  expect(meters.map((one) => one.getAttribute('aria-label'))).toEqual(words)
  expect(meters.map((one) => one.getAttribute('aria-valuenow'))).toEqual(['88', '0', '30', '15', '50'])
})
