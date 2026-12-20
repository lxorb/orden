import { expect, test, vi } from 'vitest'
import { type Camera, type Frames, panned } from './camera'
import { Coast } from './coast'

function plane(room = Infinity) {
  let now = 1000
  let next = 1
  const waiting = new Map<number, (now: number) => void>()
  const frames: Frames = {
    ask: (run) => {
      waiting.set(next, run)
      return next++
    },
    drop: (frame) => void waiting.delete(frame),
    now: () => now,
  }
  const view = { camera: { x: 0, y: 0, scale: 2 } as Camera }
  const coast = new Coast({
    camera: () => view.camera,
    pan: (dx, dy) => {
      const wanted = panned(view.camera, dx, dy)
      view.camera = { ...wanted, y: Math.max(-room, Math.min(room, wanted.y)) }
    },
    frames: () => frames,
  })
  const frame = (ms = 1000 / 60) => {
    now += ms
    const due = [...waiting.values()]
    waiting.clear()
    for (const run of due) run(now)
  }
  const drag = (speed: number, moves = 8, rest = 0) => {
    for (let one = 0; one <= moves; one++) {
      coast.track(1, 100, 500 - one * speed * 16, now)
      now += 16
    }
    now += rest
    return coast.release(1, now)
  }
  return { view, coast, frame, drag, waiting }
}
test('a fling coasts on at the finger speed, slows every frame and comes to rest', () => {
  const { view, frame, drag, waiting } = plane()
  expect(drag(1.5)).toBe(true)
  const steps: number[] = []
  for (let one = 0; one < 400 && waiting.size; one++) {
    const before = view.camera.y
    frame()
    steps.push(view.camera.y - before)
  }
  expect(waiting.size).toBe(0)
  expect(steps[0]).toBeGreaterThan(10)
  for (let one = 1; one < steps.length; one++) expect(steps[one]).toBeLessThan(steps[one - 1] ?? 0)
  expect(steps[steps.length - 1]).toBeLessThan(0.5)
  expect(view.camera.y * 2).toBeGreaterThan(450)
})
test('a faster fling goes further', () => {
  const far = (speed: number) => {
    const { view, frame, drag, waiting } = plane()
    drag(speed)
    while (waiting.size) frame()
    return view.camera.y
  }
  expect(far(3)).toBeGreaterThan(far(1) * 2.5)
})
test('how far it goes does not depend on the frame rate', () => {
  const far = (ms: number) => {
    const { view, frame, drag, waiting } = plane()
    drag(2)
    while (waiting.size) frame(ms)
    return view.camera.y
  }
  expect(far(8) / far(32)).toBeCloseTo(1, 1)
})
test('a finger that rests before it lifts, or moves slowly, leaves the plane where it is', () => {
  expect(plane().drag(1.5, 8, 80)).toBe(false)
  expect(plane().drag(0.05)).toBe(false)
})
test('a touch stops it, and so does anything else that moves the view', () => {
  const touched = plane()
  touched.drag(1.5)
  touched.frame()
  expect(touched.coast.stop()).toBe(true)
  expect(touched.waiting.size).toBe(0)
  expect(touched.coast.stop()).toBe(false)
  const zoomed = plane()
  zoomed.drag(1.5)
  zoomed.frame()
  zoomed.view.camera = { ...zoomed.view.camera, scale: 1 }
  const held = zoomed.view.camera
  zoomed.frame()
  expect(zoomed.view.camera).toBe(held)
  expect(zoomed.waiting.size).toBe(0)
})
test('it ends at the edge of what can be seen', () => {
  const { view, frame, drag, waiting } = plane(30)
  drag(2)
  for (let one = 0; one < 20; one++) frame()
  expect(view.camera.y).toBe(30)
  expect(waiting.size).toBe(0)
})
test('a fling coasts for a reader who asked for less movement, as a native scroll does', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query }))
  try {
    const { view, frame, drag, waiting } = plane()
    expect(drag(2)).toBe(true)
    while (waiting.size) frame()
    expect(view.camera.y * 2).toBeGreaterThan(450)
  } finally {
    vi.unstubAllGlobals()
  }
})
test('nothing coasts for another finger, nor after the touch was cancelled', () => {
  const { coast } = plane()
  coast.track(1, 0, 0, 0)
  coast.track(1, 0, 60, 16)
  expect(coast.release(2, 20)).toBe(false)
  const cancelled = plane()
  cancelled.coast.track(1, 0, 0, 0)
  cancelled.coast.track(1, 0, 60, 16)
  cancelled.coast.forget()
  expect(cancelled.coast.release(1, 20)).toBe(false)
  expect(cancelled.waiting.size).toBe(0)
})
