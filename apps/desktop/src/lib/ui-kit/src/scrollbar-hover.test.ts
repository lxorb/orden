// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { overlayScrollbar } from './scrollbar'

let frames: FrameRequestCallback[] = []
const flush = () => {
  for (let round = 0; round < 3 && frames.length; round++) {
    const now = frames
    frames = []
    for (const run of now) run(0)
  }
}
beforeEach(() => {
  frames = []
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run))
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = () => undefined
      disconnect = () => undefined
    },
  )
})
afterEach(() => {
  flush()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function scrolled() {
  const host = document.createElement('div')
  const list = document.createElement('div')
  host.append(list)
  document.body.append(host)
  const sizes: Record<string, number> = { clientHeight: 400, clientWidth: 300, scrollHeight: 1600 }
  Object.defineProperty(list, 'scrollTop', { value: 0, writable: true })
  for (const [name, value] of Object.entries(sizes)) Object.defineProperty(list, name, { value })
  const bar = overlayScrollbar(list, host)
  const strip = host.querySelector<HTMLElement>('.orden-scrollbar')!
  const thumb = host.querySelector<HTMLElement>('.orden-scrollbar-thumb')!
  const boxes = vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue(new DOMRect(290, 0, 10, 400))
  flush()
  const lit = () => strip.classList.contains('is-lit')
  const point = (type: string, x: number, y: number, on: HTMLElement = list) =>
    on.dispatchEvent(
      Object.assign(new MouseEvent(type, { clientX: x, clientY: y, buttons: 1, bubbles: true }), { pointerId: 1 }),
    )
  return { host, list, bar, strip, thumb, boxes, lit, point }
}
describe('an auto-hiding scrollbar shows by hand only (lxorb/orden-issues#3103)', () => {
  test('stays dark while the app scrolls or redraws, and when a layer over a still pointer goes', () => {
    const { list, bar, lit } = scrolled()
    list.dispatchEvent(new Event('scroll'))
    bar.redraw()
    list.dispatchEvent(new MouseEvent('pointerenter'))
    flush()
    expect(lit()).toBe(false)
    list.dispatchEvent(new MouseEvent('pointermove', { clientX: 100, clientY: 120, bubbles: true }))
    expect(lit()).toBe(true)
  })
  test.each(['wheel', 'touchmove', 'keydown', 'pointerdown', 'dragover'])(
    'after a %s it shows once something scrolls, and an app that scrolls on from there does not keep it shown',
    (type) => {
      const { list, lit } = scrolled()
      list.dispatchEvent(new Event(type, { bubbles: true }))
      expect(lit()).toBe(false)
      list.dispatchEvent(new Event('scroll'))
      expect(lit()).toBe(true)
      for (let piece = 0; piece < 5; piece++) {
        list.dispatchEvent(new Event('scrollend'))
        vi.advanceTimersByTime(400)
        list.dispatchEvent(new Event('scroll'))
      }
      expect(lit()).toBe(false)
    },
  )
  test('hears a key while nothing has the focus, and none that goes to another part of the page', () => {
    const { list, lit } = scrolled()
    const field = document.body.appendChild(document.createElement('input'))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    list.dispatchEvent(new Event('scroll'))
    expect(lit()).toBe(false)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    list.dispatchEvent(new Event('scroll'))
    expect(lit()).toBe(true)
  })
})
describe('an auto-hiding scrollbar under the pointer (lxorb/orden-issues#1930)', () => {
  test('shows when the pointer comes over its strip, without any scroll, and stays while it rests there', () => {
    const { lit, point, bar } = scrolled()
    expect(lit()).toBe(false)
    point('pointermove', 295, 120)
    flush()
    expect(lit()).toBe(true)
    vi.advanceTimersByTime(10_000)
    expect(lit()).toBe(true)
    bar.stop()
  })
  test('fades a while after the pointer moves off the strip or out of the area', () => {
    const { lit, point, host } = scrolled()
    point('pointermove', 295, 120)
    flush()
    point('pointermove', 150, 120)
    flush()
    expect(lit()).toBe(true)
    vi.advanceTimersByTime(2_000)
    expect(lit()).toBe(false)
    point('pointermove', 299, 10)
    flush()
    expect(lit()).toBe(true)
    host.dispatchEvent(new MouseEvent('pointerleave'))
    vi.advanceTimersByTime(2_000)
    expect(lit()).toBe(false)
  })
  test('reads no layout when the pointer moves, only in the next frame', () => {
    const { boxes, point } = scrolled()
    boxes.mockClear()
    point('pointermove', 295, 120)
    point('pointermove', 296, 130)
    expect(boxes).not.toHaveBeenCalled()
    flush()
    expect(boxes).toHaveBeenCalledTimes(1)
  })
  test('a touch passing the edge does not count as hovering', () => {
    const { lit, list } = scrolled()
    list.dispatchEvent(
      Object.assign(new MouseEvent('pointermove', { clientX: 295, clientY: 120, bubbles: true }), {
        pointerType: 'touch',
      }),
    )
    flush()
    expect(lit()).toBe(false)
  })
  test('can be grabbed and dragged from the hover state and stays shown while held and hovered', () => {
    const { lit, point, list, thumb } = scrolled()
    Object.assign(thumb, { setPointerCapture: () => undefined })
    point('pointermove', 295, 20)
    flush()
    point('pointerdown', 295, 20, thumb)
    point('pointermove', 150, 120, thumb)
    flush()
    expect(list.scrollTop).toBe(400)
    vi.advanceTimersByTime(5_000)
    expect(lit()).toBe(true)
    point('pointerup', 150, 120, thumb)
    vi.advanceTimersByTime(2_000)
    expect(lit()).toBe(false)
  })
})
