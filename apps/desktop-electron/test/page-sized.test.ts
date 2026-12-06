import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { whenSized } from '../src/page-sized'

function view(width: number, height: number) {
  const heard = new Set<() => void>()
  return {
    innerWidth: width,
    innerHeight: height,
    heard,
    addEventListener: (_type: 'resize', one: () => void) => heard.add(one),
    removeEventListener: (_type: 'resize', one: () => void) => heard.delete(one),
  }
}
describe('Pass starts in a frame only once the frame has its size', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  it('starts at once in a frame that has its size', () => {
    const then = vi.fn()
    whenSized(view(400, 160), then)
    expect(then).toHaveBeenCalledOnce()
  })
  it('waits while a frame of another site has no size yet, as a hidden page gives it no resize event', () => {
    const frame = view(0, 0)
    const then = vi.fn()
    whenSized(frame, then)
    vi.advanceTimersByTime(1000)
    expect(then).not.toHaveBeenCalled()
    frame.innerWidth = 400
    frame.innerHeight = 160
    vi.advanceTimersByTime(250)
    expect(then).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(5000)
    expect(then).toHaveBeenCalledOnce()
    expect(frame.heard.size).toBe(0)
  })
  it('starts on a resize after the polling gave up', () => {
    const frame = view(0, 0)
    const then = vi.fn()
    whenSized(frame, then)
    vi.advanceTimersByTime(60_000)
    expect(then).not.toHaveBeenCalled()
    frame.innerWidth = 10
    frame.innerHeight = 10
    for (const one of frame.heard) one()
    expect(then).toHaveBeenCalledOnce()
  })
})
