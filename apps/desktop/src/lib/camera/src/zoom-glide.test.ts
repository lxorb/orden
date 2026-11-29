import { describe, expect, test } from 'vitest'
import {
  type Camera,
  CLOSEST,
  clampScale,
  type Frames,
  graphPoint,
  wheelEase,
  zoomed,
  ZOOM_EASE,
  ZOOM_FOLLOW,
  zoomGlide,
} from './camera'

const WIDE = 800
const HIGH = 600
function played() {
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
  const frame = (ms = 1000 / 60) => {
    now += ms
    const due = [...waiting.values()]
    waiting.clear()
    for (const run of due) run(now)
  }
  return { frames, frame, waiting }
}
function canvas(still = false) {
  const clock = played()
  const view = { camera: { x: 40, y: -20, scale: 1 } as Camera }
  const glide = zoomGlide<{ x: number; y: number }>({
    scale: () => view.camera.scale,
    zoom: (at, by) => (view.camera = zoomed(view.camera, WIDE, HIGH, at.x, at.y, by)),
    limit: (scale) => clampScale(scale),
    still: () => still,
    frames: () => clock.frames,
  })
  return { ...clock, view, glide }
}
const at = { x: 610, y: 140 }
describe('a zoom glides', () => {
  test('a wheel notch eases over frames that each move only a little, and lands exactly on the notch', () => {
    const { view, glide, frame, waiting } = canvas()
    glide.toward(at, 1.2)
    expect(view.camera.scale).toBe(1)
    let before = view.camera.scale
    let sharpest = 0
    for (let one = 0; one < 60 && waiting.size; one++) {
      frame()
      const step = Math.log(view.camera.scale / before)
      expect(step).toBeGreaterThanOrEqual(0)
      sharpest = Math.max(sharpest, step)
      before = view.camera.scale
    }
    expect(waiting.size).toBe(0)
    expect(view.camera.scale).toBeCloseTo(1.2, 12)
    expect(sharpest).toBeLessThan(Math.log(1.2) * 0.25)
  })
  test('the point under the pointer stays under it on every frame', () => {
    const { view, glide, frame, waiting } = canvas()
    const under = graphPoint(view.camera, WIDE, HIGH, at.x, at.y)
    glide.toward(at, 1 / 1.44)
    while (waiting.size) {
      frame()
      const still = graphPoint(view.camera, WIDE, HIGH, at.x, at.y)
      expect(still.x).toBeCloseTo(under.x, 9)
      expect(still.y).toBeCloseTo(under.y, 9)
    }
    expect(view.camera.scale).toBeCloseTo(1 / 1.44, 12)
  })
  test('notches that come faster than it glides add up to one goal with no restart and no jump', () => {
    const { view, glide, frame, waiting } = canvas()
    let before = view.camera.scale
    let sharpest = 0
    for (let one = 0; one < 90 && (one < 30 || waiting.size); one++) {
      if (one % 6 === 0 && one < 30) glide.toward(at, 1.2)
      frame()
      const step = Math.log(view.camera.scale / before)
      expect(step).toBeGreaterThanOrEqual(0)
      sharpest = Math.max(sharpest, step)
      before = view.camera.scale
    }
    expect(view.camera.scale).toBeCloseTo(1.2 ** 5, 9)
    expect(sharpest).toBeLessThan(Math.log(1.2) * 0.5)
  })
  test('a frame stamped before the turn was read moves nothing yet and the glide goes on', () => {
    const { view, glide, frame, waiting } = canvas()
    glide.toward(at, 1.2)
    frame(-4)
    expect(view.camera.scale).toBe(1)
    expect(waiting.size).toBe(1)
    while (waiting.size) frame()
    expect(view.camera.scale).toBeCloseTo(1.2, 12)
  })
  test('a frame that comes late does not leap further than a thirtieth of a second', () => {
    const { view, glide, frame } = canvas()
    glide.toward(at, 2)
    frame(500)
    expect(view.camera.scale).toBeGreaterThan(1)
    expect(view.camera.scale).toBeLessThan(2 ** 0.4)
  })
  test('fingers on a trackpad are followed more tightly than a wheel notch', () => {
    expect(wheelEase({ deltaY: 100 })).toBe(ZOOM_EASE)
    expect(wheelEase({ deltaY: -3, deltaMode: 1 })).toBe(ZOOM_EASE)
    expect(wheelEase({ deltaY: -4.5 })).toBe(ZOOM_FOLLOW)
    const slow = canvas()
    const tight = canvas()
    slow.glide.toward(at, 1.5, ZOOM_EASE)
    tight.glide.toward(at, 1.5, ZOOM_FOLLOW)
    slow.frame()
    tight.frame()
    expect(tight.view.camera.scale).toBeGreaterThan(slow.view.camera.scale)
  })
  test('reduced motion zooms at once and asks for no frame', () => {
    const { view, glide, waiting } = canvas(true)
    glide.toward(at, 1.2)
    expect(view.camera.scale).toBeCloseTo(1.2, 12)
    expect(waiting.size).toBe(0)
  })
  test('with nothing to draw frames it zooms at once', () => {
    const view = { camera: { x: 0, y: 0, scale: 1 } as Camera }
    const glide = zoomGlide<{ x: number; y: number }>({
      scale: () => view.camera.scale,
      zoom: (where, by) => (view.camera = zoomed(view.camera, WIDE, HIGH, where.x, where.y, by)),
      frames: () => null,
    })
    glide.toward(at, 1.2)
    expect(view.camera.scale).toBeCloseTo(1.2, 12)
  })
  test('turning on past the closest owes nothing, so the first turn back zooms out at once', () => {
    const { view, glide, frame, waiting } = canvas()
    view.camera = { ...view.camera, scale: CLOSEST / 1.1 }
    for (let one = 0; one < 10; one++) glide.toward(at, 1.2)
    expect(glide.goal()).toBeCloseTo(CLOSEST, 9)
    while (waiting.size) frame()
    expect(view.camera.scale).toBeCloseTo(CLOSEST, 9)
    glide.toward(at, 1 / 1.2)
    frame()
    expect(view.camera.scale).toBeLessThan(CLOSEST)
  })
  test('a zoom made by hand meanwhile, like a pinch, takes over and the rest is dropped', () => {
    const { view, glide, frame, waiting } = canvas()
    glide.toward(at, 2)
    frame()
    view.camera = zoomed(view.camera, WIDE, HIGH, 10, 10, 0.5)
    const pinched = view.camera.scale
    frame()
    expect(view.camera.scale).toBe(pinched)
    expect(waiting.size).toBe(0)
    expect(glide.goal()).toBe(pinched)
  })
  test('a pan meanwhile is kept and the zoom goes on around the pointer', () => {
    const { view, glide, frame, waiting } = canvas()
    glide.toward(at, 1.5)
    frame()
    view.camera = { ...view.camera, x: view.camera.x + 30 }
    const under = graphPoint(view.camera, WIDE, HIGH, at.x, at.y)
    while (waiting.size) frame()
    expect(view.camera.scale).toBeCloseTo(1.5, 9)
    expect(graphPoint(view.camera, WIDE, HIGH, at.x, at.y).x).toBeCloseTo(under.x, 9)
  })
  test('finishing lands on the goal at once, stopping leaves the camera where it is', () => {
    const one = canvas()
    one.glide.toward(at, 1.5)
    one.frame()
    one.glide.finish()
    expect(one.view.camera.scale).toBeCloseTo(1.5, 12)
    expect(one.waiting.size).toBe(0)
    const other = canvas()
    other.glide.toward(at, 1.5)
    other.frame()
    const halfway = other.view.camera.scale
    other.glide.stop()
    other.frame()
    expect(other.view.camera.scale).toBe(halfway)
    expect(other.waiting.size).toBe(0)
  })
})
