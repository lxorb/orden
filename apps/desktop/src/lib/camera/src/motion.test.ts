import { describe, expect, test, vi } from 'vitest'
import { type Camera, panned } from './camera'
import { type Frames, Motion, slowed } from './motion'

const FRAME = 1000 / 60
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
  const motion = new Motion({
    camera: () => view.camera,
    pan: (dx, dy) => {
      const wanted = panned(view.camera, dx, dy)
      view.camera = { ...wanted, y: Math.max(-room, Math.min(room, wanted.y)) }
    },
    frames: () => frames,
  })
  const frame = (ms = FRAME) => {
    now += ms
    const due = [...waiting.values()]
    waiting.clear()
    for (const run of due) run(now)
  }
  const finger = (clientY: number) => ({ pointerId: 1, clientX: 100, clientY, timeStamp: now })
  const flick = (speed: number, { waits = 0, rests = 0, moves = 8 } = {}) => {
    const caught = motion.hold(finger(500))
    now += waits
    for (let one = 1; one <= moves; one++) {
      now += 10
      motion.follow(1, [finger(500 - one * speed * 10)])
    }
    now += rests
    return { caught, coasts: motion.release(finger(0)) }
  }
  const speed = () => {
    const { y } = view.camera
    frame()
    return ((view.camera.y - y) * view.camera.scale) / FRAME
  }
  const end = (ms = FRAME) => {
    while (waiting.size) frame(ms)
    return view.camera.y * view.camera.scale
  }
  return { view, motion, frame, flick, speed, end, waiting }
}
describe('a flick', () => {
  test('goes on at the speed of the finger, slows every frame and comes to rest', () => {
    const { flick, speed, waiting } = plane()
    expect(flick(2).coasts).toBe(true)
    let before = speed()
    expect(before).toBeCloseTo(2, 1)
    while (waiting.size) {
      const now = speed()
      expect(now).toBeLessThan(before)
      before = now
    }
    expect(before).toBeLessThan(0.01)
  })
  test('goes as far in slow frames as in fast ones', () => {
    const [fast, slow] = [plane(), plane()]
    fast.flick(3)
    slow.flick(3)
    expect(fast.end(7)).toBeCloseTo(slow.end(90), 6)
  })
  test('while the page still coasts adds to its speed, however often', () => {
    const { flick, frame, speed } = plane()
    flick(2)
    let before = speed()
    for (let turn = 0; turn < 3; turn++) {
      for (let one = 0; one < 6; one++) frame()
      expect(flick(2).caught).toBe(true)
      const now = speed()
      expect(now).toBeGreaterThan(before + 0.8)
      before = now
    }
  })
  test.each([
    ['the other way', -2, {}, -2],
    ['after the finger rested on the page', 2, { waits: 150 }, 2],
    ['after a slow drag that never paused', 0.3, { moves: 100 }, 0.3],
  ])('%s starts from its own speed', (_name, way, held, expected) => {
    const { flick, speed } = plane()
    flick(4)
    speed()
    flick(way, held)
    expect(speed()).toBeCloseTo(expected, 1)
  })
  test('moves on from where the finger lifted, without a jump over the time since it last moved', () => {
    const { flick, speed } = plane()
    flick(2, { rests: 40 })
    expect(speed()).toBeCloseTo(2, 1)
  })
  test('leaves the page alone when the finger rested before it lifted, or barely moved', () => {
    expect(plane().flick(2, { rests: 80 }).coasts).toBe(false)
    expect(plane().flick(0.05).coasts).toBe(false)
  })
  test('coasts for a reader who asked for less movement, as a native scroll does', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query }))
    try {
      const { flick, end } = plane()
      expect(flick(2).coasts).toBe(true)
      expect(end()).toBeGreaterThan(450)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
describe('one thing moves the view at a time', () => {
  const at = { pointerId: 1, clientX: 0, clientY: 0, timeStamp: 0 }
  test.each<[string, (one: ReturnType<typeof plane>) => void]>([
    ['a finger', ({ motion }) => motion.hold(at)],
    ['a stop', ({ motion }) => motion.stop()],
    ['anybody who sets it', ({ view }) => (view.camera = { ...view.camera, x: 7 })],
  ])('and %s ends what was going', (_name, act) => {
    for (const start of [(one) => one.flick(2), (one) => one.motion.glide(900)] as ((
      one: ReturnType<typeof plane>,
    ) => void)[]) {
      const one = plane()
      start(one)
      one.frame()
      act(one)
      const { camera } = one.view
      one.end()
      expect(one.view.camera).toBe(camera)
    }
  })
  test('a glide takes over from a coast and lands on its goal', () => {
    const { flick, motion, frame, end } = plane()
    flick(5)
    frame()
    motion.glide(40)
    expect(end()).toBeCloseTo(80, 9)
  })
  test('a coast ends at the edge of what can be seen', () => {
    const { view, flick, frame, waiting } = plane(30)
    flick(2)
    for (let one = 0; one < 20; one++) frame()
    expect(view.camera.y).toBe(30)
    expect(waiting.size).toBe(0)
  })
  test('another finger, or a cancelled one, starts nothing', () => {
    const { motion, waiting } = plane()
    motion.hold(at)
    motion.follow(1, [{ ...at, clientY: 60, timeStamp: 16 }])
    expect(motion.release({ ...at, pointerId: 2, timeStamp: 20 })).toBe(false)
    motion.letGo(at)
    expect(motion.release({ ...at, timeStamp: 20 })).toBe(false)
    expect(waiting.size).toBe(0)
  })
})
test('slowing in two steps is slowing in one', () => {
  const half = slowed({ x: 3, y: -4 }, 400)
  const rest = slowed(half.speed, 600)
  const whole = slowed({ x: 3, y: -4 }, 1000)
  expect(half.went.y + rest.went.y).toBeCloseTo(whole.went.y, 9)
  expect(rest.speed.x).toBeCloseTo(whole.speed.x, 9)
})
