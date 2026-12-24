import { afterEach, expect, test, vi } from 'vitest'

async function motion(asked: { still: boolean } | null) {
  vi.resetModules()
  const matchMedia = (query: string) => ({
    get matches() {
      return query === '(prefers-reduced-motion: reduce)' && asked?.still
    },
  })
  vi.stubGlobal('window', asked ? { matchMedia } : {})
  return import('./motion')
}
afterEach(() => vi.unstubAllGlobals())
test('a move takes the time it was given, and none once the reader asks for less movement', async () => {
  const asked = { still: false }
  const { dur, LAYER, stillness } = await motion(asked)
  const said = () => [stillness(), dur(220), LAYER.fade, LAYER.rise]
  expect(said()).toEqual([false, 220, 130, 190])
  asked.still = true
  expect(said()).toEqual([true, 0, 0, 0])
})
test('a move takes the time it was given where nothing can be asked', async () => {
  const { dur, stillness } = await motion(null)
  expect([stillness(), dur(190)]).toEqual([false, 190])
})
test('a transition that does not move reads no style, so the page is not laid out for it', async () => {
  const { fade, fly, scale, slide } = await motion({ still: true })
  const node = {} as Element
  const read = vi.fn(() => ({ opacity: '1', transform: 'none' }))
  vi.stubGlobal('getComputedStyle', read)
  for (const move of [fade, fly, scale, slide]) {
    expect(move(node, { duration: 0, delay: 40 })).toEqual({ delay: 40, duration: 0 })
  }
  expect(read).not.toHaveBeenCalled()
  expect([fly(node, { duration: 120, y: 8 }).duration, fly(node).duration]).toEqual([120, 400])
  expect(read).toHaveBeenCalledTimes(2)
})
