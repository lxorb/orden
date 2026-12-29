import { describe, expect, test } from 'vitest'
import { FreeScroll } from './free-scroll'

function rounded(one: { x: number; y: number }) {
  return { x: Math.round(one.x * 100) / 100, y: Math.round(one.y * 100) / 100 }
}
function learnt() {
  const free = new FreeScroll()
  free.fingers(2)
  free.wheel({ deltaX: 0, deltaY: 40, timeStamp: 11 })
  free.pan(3, 4, 20)
  free.wheel({ deltaX: 0, deltaY: 40, timeStamp: 21 })
  return free
}
const PACE = 1000 / 60
const wheel = (deltaY: number, timeStamp: number) => ({ deltaX: 0, deltaY, timeStamp })
describe('two fingers on a touchpad the engine holds to one axis', () => {
  test('every step of a flick goes as far as the wheel says, under the fingers and after they lift', () => {
    const free = new FreeScroll()
    free.fingers(2)
    const steps = Array.from({ length: 90 }, (_, at) => (at < 14 ? 24.5 : 24.5 * 0.955 ** (at - 14)))
    const went = steps.map((deltaY, at) => {
      if (at < 14 && at % 3) free.pan(0, -1.5, at * PACE - 4)
      if (at === 14) free.fingers(0)
      return free.wheel(wheel(deltaY, at * PACE)).y
    })
    expect(went).toEqual(steps)
  })
  test('pan the way the fingers go, whichever way round the wheel counts', () => {
    const free = new FreeScroll()
    free.fingers(2)
    free.wheel(wheel(-12, 5))
    free.pan(3, 4, 10)
    expect(rounded(free.wheel(wheel(-48, 11)))).toEqual({ x: -36, y: -48 })
    expect(rounded(free.wheel(wheel(-24, 21)))).toEqual({ x: -18, y: -24 })
    free.fingers(0)
    free.fingers(2)
    free.pan(-2, 2, 30)
    expect(rounded(free.wheel(wheel(-24, 31)))).toEqual({ x: 24, y: -24 })
    expect(free.wheel({ deltaX: 5, deltaY: -24, timeStamp: 41 })).toEqual({ x: 5, y: -24 })
  })
  test('lifted, the glide the engine sends on keeps the way the fingers went', () => {
    const free = learnt()
    free.fingers(0)
    expect(rounded(free.wheel(wheel(8, 100)))).toEqual({ x: 6, y: 8 })
    expect(rounded(free.wheel(wheel(4, 150)))).toEqual({ x: 3, y: 4 })
  })
  test.each([3, 20])('fingers %i steps down and then across take the view with them both ways', (down) => {
    const free = new FreeScroll()
    free.fingers(2)
    const stands = { x: 0, y: 0 }
    for (let at = 0; at < down + 40; at++) {
      const [dx, dy] = at < down ? [0, -3] : [-3, -0.1]
      free.pan(dx, dy, at * PACE - 4)
      const out = free.wheel(wheel(dy * -8, at * PACE))
      stands.x += out.x
      stands.y += out.y
    }
    expect(stands.y).toBeCloseTo(8 * (down * 3 + 40 * 0.1), 6)
    expect(stands.x).toBeGreaterThan(8 * 40 * 3 * 0.95)
    expect(stands.x).toBeLessThan(8 * 40 * 3 * 1.07)
    free.fingers(0)
    expect(free.wheel(wheel(6, 60 * PACE)).x).toBeCloseTo(0, 6)
  })
})
describe('anything else', () => {
  test('a mouse wheel, or a touchpad that tells nothing, scrolls as the wheel says', () => {
    const free = new FreeScroll()
    expect(free.wheel({ deltaX: 0, deltaY: 100, timeStamp: 1 })).toEqual({ x: 0, y: 100 })
    expect(free.wheel({ deltaX: 40, deltaY: 0, timeStamp: 2 })).toEqual({ x: 40, y: 0 })
  })
  test('a wheel long after the fingers went is a wheel again', () => {
    const free = learnt()
    free.fingers(0)
    expect(free.wheel({ deltaX: 0, deltaY: 100, timeStamp: 5000 })).toEqual({ x: 0, y: 100 })
  })
})
describe('a mouse wheel beside the touchpad', () => {
  test('scrolls while two fingers rest still on the touchpad', () => {
    const free = learnt()
    expect(free.wheel({ deltaX: 0, deltaY: 100, timeStamp: 1000 })).toEqual({ x: 0, y: 100 })
    expect(free.wheel({ deltaX: 0, deltaY: 100, timeStamp: 1050 })).toEqual({ x: 0, y: 100 })
  })
  test('still scrolls when the lift of the fingers was never heard', () => {
    const free = learnt()
    for (let at = 5000; at < 5500; at += 50) {
      expect(free.wheel({ deltaX: 0, deltaY: -100, timeStamp: at })).toEqual({ x: 0, y: -100 })
    }
  })
  test('is not bent along the way the fingers last went', () => {
    const free = learnt()
    free.fingers(0)
    expect(rounded(free.wheel({ deltaX: 0, deltaY: 8, timeStamp: 100 }))).toEqual({ x: 6, y: 8 })
    for (let at = 180; at < 1200; at += 50) {
      expect(free.wheel({ deltaX: 0, deltaY: 100, timeStamp: at })).toEqual({ x: 0, y: 100 })
    }
  })
})
test('a wheel that counts in lines or pages, as Firefox reports a mouse wheel moves as far as one that counts in pixels', () => {
  const free = new FreeScroll()
  expect(free.wheel({ deltaX: 0, deltaY: 3, deltaMode: 1, timeStamp: 5 })).toEqual({
    x: 0,
    y: 120,
  })
  expect(free.wheel({ deltaX: -1, deltaY: 0, deltaMode: 2, timeStamp: 900 }).x).toBeLessThan(-100)
})
describe('a wheel told from a touchpad', () => {
  const at = (deltaY: number, timeStamp: number, more: { deltaX?: number; deltaMode?: number } = {}) => ({
    deltaX: 0,
    deltaY,
    timeStamp,
    ...more,
  })
  test('notched steps of a mouse wheel, in lines or in whole pixels, are a wheel', () => {
    const free = new FreeScroll()
    expect(free.notched(at(3, 0, { deltaMode: 1 }))).toBe(true)
    expect(free.notched(at(100, 1000))).toBe(true)
    expect(free.notched(at(-100, 1050))).toBe(true)
    expect(free.notched(at(53, 2000))).toBe(true)
  })
  test('fine pixel deltas, or any sideways movement, are a touchpad', () => {
    const free = new FreeScroll()
    expect(free.notched(at(4.5, 0))).toBe(false)
    expect(free.notched(at(12, 1000))).toBe(false)
    expect(free.notched(at(100, 2000, { deltaX: 3 }))).toBe(false)
  })
  test('a touchpad stream stays a touchpad when its glide sends a large whole step', () => {
    const free = new FreeScroll()
    expect(free.notched(at(6.25, 0))).toBe(false)
    expect(free.notched(at(120, 16))).toBe(false)
    expect(free.notched(at(100, 32))).toBe(false)
    expect(free.notched(at(100, 1000))).toBe(true)
  })
  test('two fingers the engine reports, or its pans, are a touchpad whatever the wheel says', () => {
    const fingers = new FreeScroll()
    fingers.fingers(2)
    expect(fingers.notched(at(100, 0))).toBe(false)
    const panning = new FreeScroll()
    panning.pan(0, 4, 995)
    expect(panning.notched(at(100, 1000))).toBe(false)
  })
})
describe('a touchpad that sends a wheel step now and then', () => {
  const at = (deltaY: number, timeStamp: number) => ({ deltaX: 0, deltaY, timeStamp })
  test('turns back into a touchpad at its first fine step, and says so once', () => {
    const free = new FreeScroll()
    expect(free.notched(at(100, 0))).toBe(true)
    expect(free.flipped).toBe(false)
    expect(free.notched(at(16.67, 12))).toBe(false)
    expect(free.flipped).toBe(true)
    expect(free.notched(at(100, 24))).toBe(false)
    expect(free.flipped).toBe(false)
  })
  test('a wheel spun fast, whole notches together, stays a wheel', () => {
    const free = new FreeScroll()
    expect(free.notched(at(100, 0))).toBe(true)
    expect(free.notched(at(200, 20))).toBe(true)
    expect(free.notched(at(100, 40))).toBe(true)
  })
  test('steps of a size that is no multiple of the first are a touchpad', () => {
    const free = new FreeScroll()
    expect(free.notched(at(60, 0))).toBe(true)
    expect(free.notched(at(90, 16))).toBe(false)
  })
})
