import { expect, test } from 'vitest'
import {
  aimed,
  boxOnScreen,
  boxToCanvas,
  type Camera,
  FARTHEST,
  flownToward,
  lookingAt,
  NEAREST,
  pinched,
  showing,
  toCanvas,
  zoomedAt,
} from './camera'

const still = { x: 0, y: 0, zoom: 1 }
const turn = { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false }
test('what is looked at is centred and fills the room, never drawn larger than it is', () => {
  const room = { x: 56, y: 66, w: 1488, h: 878 }
  for (const what of [
    { x: 0, y: 0, w: 1556, h: 1225 },
    { x: 1688, y: 1502, w: 1337, h: 936 },
  ]) {
    const { x, y, w, h } = boxOnScreen(lookingAt(what, room), what)
    expect(x + w / 2).toBeCloseTo(room.x + room.w / 2)
    expect(y + h / 2).toBeCloseTo(room.y + room.h / 2)
    expect(Math.max(w / room.w, h / room.h)).toBeCloseTo(1)
  }
  expect(lookingAt({ x: 0, y: 0, w: 10, h: 10 }, room).zoom).toBe(1)
})
test('what would get too small is looked at in part, from edge to edge, with the window in front in view', () => {
  const room = { x: 20, y: 50, w: 350, h: 700 }
  const long = { x: 0, y: 0, w: 900, h: 3000 }
  for (const [x, y] of [
    [0, 0],
    [350, 1400],
    [800, 2920],
  ] as const) {
    const first = { x, y, w: 100, h: 80 }
    const camera = lookingAt(long, room, 0.9, first)
    const [all, front] = [boxOnScreen(camera, long), boxOnScreen(camera, first)]
    expect(all.h).toBeCloseTo(2700)
    expect(front.x).toBeGreaterThanOrEqual(room.x - 0.01)
    expect(front.x + front.w).toBeLessThanOrEqual(room.x + room.w + 0.01)
    expect(all.x).toBeLessThanOrEqual(room.x + 0.01)
    expect(all.x + all.w).toBeGreaterThanOrEqual(room.x + room.w - 0.01)
    expect(front.y).toBeGreaterThanOrEqual(room.y - 0.01)
    expect(front.y + front.h).toBeLessThanOrEqual(room.y + room.h + 0.01)
    expect(all.y).toBeLessThanOrEqual(room.y + 0.01)
    expect(all.y + all.h).toBeGreaterThanOrEqual(room.y + room.h - 0.01)
  }
})
test('zooming keeps the point under the pointer, within what can be read', () => {
  const nearer = zoomedAt(still, { x: 300, y: 200 }, 1.5)
  expect(nearer.zoom).toBe(1.5)
  expect(toCanvas(nearer, { x: 300, y: 200 })).toEqual({ x: 300, y: 200 })
  expect(zoomedAt(still, { x: 0, y: 0 }, 100).zoom).toBe(NEAREST)
  expect(zoomedAt(still, { x: 0, y: 0 }, 0.001).zoom).toBe(FARTHEST)
})
test('the wheel zooms by its turn, a notch by its whole step and fingers by no more than a small one', () => {
  expect(aimed(1, { ...turn, deltaX: 30 }).zoom).toBe(1)
  expect(aimed(1, { ...turn, deltaY: -10 }).zoom).toBeGreaterThan(1)
  expect(aimed(1, { ...turn, deltaY: 10 }).zoom).toBeLessThan(1)
  expect(aimed(1, { ...turn, deltaY: -100 }).zoom).toBeCloseTo(Math.exp(0.2))
  expect(aimed(1, { ...turn, deltaY: -100, ctrlKey: true }).zoom).toBeCloseTo(Math.exp(0.2))
  expect(aimed(1, { ...turn, deltaY: -3.5, ctrlKey: true }).zoom).toBeCloseTo(Math.exp(0.035))
  expect(aimed(1, { ...turn, deltaY: -70.5 }).zoom).toBeCloseTo(Math.exp(0.08))
})
test('two fingers on glass move by their middle and zoom by their spread', () => {
  const at = (x: number) => ({ x, y: 100 })
  const after = pinched(still, [at(100), at(200)], [at(60), at(260)])
  expect(after.zoom).toBeCloseTo(2)
  expect(toCanvas(after, at(160)).x).toBeCloseTo(150)
})
test('a window walked to off screen is brought just into view', () => {
  const room = { x: 0, y: 0, w: 1000, h: 800 }
  expect(showing(still, { x: 1100, y: 10, w: 200, h: 100 }, room)).toEqual({ x: -300, y: 0, zoom: 1 })
  expect(showing(still, { x: 10, y: 10, w: 200, h: 100 }, room)).toEqual(still)
})
test('a box taken to the canvas and back is where it was on the screen', () => {
  const camera = { x: 10, y: 0, zoom: 2 }
  const box = { x: 30, y: 20, w: 100, h: 50 }
  expect(boxToCanvas(camera, box)).toEqual({ x: 10, y: 10, w: 50, h: 25 })
  expect(boxOnScreen(camera, boxToCanvas(camera, box))).toEqual(box)
})
test('a flight ends on its goal itself, within two seconds', () => {
  const goal: Camera = { x: 252.9, y: 66, zoom: 0.347 }
  let camera: Camera = { x: 242.4, y: 66, zoom: 0.717 }
  for (let frame = 0; frame < 120; frame++) camera = flownToward(camera, goal, 1 / 60)
  expect(camera).toBe(goal)
})
