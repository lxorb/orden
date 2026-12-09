// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { repaints } from '../src/api'

const filled = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: filled } as never)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})
test('canvases that come back together are one repaint, and the next loss is heard too', () => {
  const made = vi.spyOn(document, 'createElement')
  repaints.watch()
  repaints.watch()
  expect(made).toHaveBeenCalledTimes(1)
  const sentinel = made.mock.results[0]?.value as HTMLCanvasElement
  expect(filled).toHaveBeenCalledTimes(1)
  const shown = document.body.appendChild(document.createElement('canvas'))
  shown.dispatchEvent(new Event('contextrestored'))
  sentinel.dispatchEvent(new Event('contextrestored'))
  expect(repaints.now).toBe(0)
  vi.runAllTimers()
  expect(repaints.now).toBe(1)
  expect(filled).toHaveBeenCalledTimes(2)
  sentinel.dispatchEvent(new Event('contextrestored'))
  vi.runAllTimers()
  expect(repaints.now).toBe(2)
})
