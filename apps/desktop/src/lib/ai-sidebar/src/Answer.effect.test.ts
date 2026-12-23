import { expect, test, vi } from 'vitest'
import { draw } from '../test/stage.svelte'

let still = false
vi.stubGlobal('matchMedia', (media: string) => ({
  media,
  get matches() {
    return still && media.includes('reduce')
  },
}))
const { FRESH } = await import('./patch-html')
const Answer = (await import('./Answer.svelte')).default
test('an answer reads in the direction of its own words, and fades in while it is written unless less motion is asked for', () => {
  for (const [live, less, fading] of [
    [false, false, 0],
    [true, false, 1],
    [true, true, 0],
  ] as const) {
    still = less
    const { target, texts, close } = draw(Answer, { html: '<p>Herons stand still.</p>', live })
    expect(target.querySelector('.words')?.getAttribute('dir')).toBe('auto')
    expect(target.querySelectorAll(`.${FRESH}`)).toHaveLength(fading)
    expect(texts('.words p')).toEqual(['Herons stand still.'])
    close()
  }
})
