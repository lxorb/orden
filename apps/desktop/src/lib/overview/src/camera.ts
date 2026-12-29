import { notchedWheel, wheelEase } from '../../camera/src/api'
import { wheelPixels } from '../../ui-kit/src/api'
import type { Box, Point } from './layout'

export interface Camera extends Point {
  zoom: number
}
export const NEAREST = 2.5
export const FARTHEST = 0.15
const readable = (zoom: number) => Math.min(NEAREST, Math.max(FARTHEST, zoom))
export const isDrag = (dx: number, dy: number): boolean => Math.hypot(dx, dy) > 5
export const toCanvas = (camera: Camera, point: Point): Point => ({
  x: (point.x - camera.x) / camera.zoom,
  y: (point.y - camera.y) / camera.zoom,
})
export const boxToCanvas = (camera: Camera, box: Box): Box => ({
  ...toCanvas(camera, box),
  w: box.w / camera.zoom,
  h: box.h / camera.zoom,
})
export const boxOnScreen = (camera: Camera, box: Box): Box => ({
  x: box.x * camera.zoom + camera.x,
  y: box.y * camera.zoom + camera.y,
  w: box.w * camera.zoom,
  h: box.h * camera.zoom,
})
export function lookingAt(what: Box, room: Box, smallest = 0, first: Box = what): Camera {
  const whole = Math.min(room.w / Math.max(what.w, 1), room.h / Math.max(what.h, 1))
  const zoom = Math.min(1, Math.max(whole, smallest))
  const start = (long: number, all: number, middle: number) => {
    const spare = long - all * zoom
    return spare < 0 ? Math.min(0, Math.max(spare, long / 2 - middle * zoom)) : spare / 2
  }
  return {
    x: room.x + start(room.w, what.w, first.x + first.w / 2 - what.x) - what.x * zoom,
    y: room.y + start(room.h, what.h, first.y + first.h / 2 - what.y) - what.y * zoom,
    zoom,
  }
}
const FLY_EASE = 0.12
export function flownToward(camera: Camera, goal: Camera, seconds: number): Camera {
  const share = 1 - Math.exp(-Math.min(1 / 30, Math.max(0, seconds)) / FLY_EASE)
  const [dx, dy, nearer] = [goal.x - camera.x, goal.y - camera.y, Math.log(goal.zoom / camera.zoom)]
  if (Math.abs(dx) + Math.abs(dy) < 0.5 && Math.abs(nearer) < 0.003) return goal
  return { x: camera.x + dx * share, y: camera.y + dy * share, zoom: camera.zoom * Math.exp(nearer * share) }
}
export function zoomedAt(camera: Camera, point: Point, factor: number): Camera {
  const zoom = readable(camera.zoom * factor)
  const at = toCanvas(camera, point)
  return { x: point.x - at.x * zoom, y: point.y - at.y * zoom, zoom }
}
export const panned = (camera: Camera, dx: number, dy: number): Camera => ({
  ...camera,
  x: camera.x + dx,
  y: camera.y + dy,
})
type Turn = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey'>
const PINCH = 0.01
const NOTCH = 0.002
const MOST = 40
export function aimed(goal: number, turn: Turn): { zoom: number; ease: number } {
  const { y } = wheelPixels(turn)
  const ease = wheelEase(turn)
  if (notchedWheel(turn)) return { zoom: readable(goal * Math.exp(-y * NOTCH)), ease }
  const rate = turn.ctrlKey || turn.metaKey ? PINCH : NOTCH
  return { zoom: readable(goal * Math.exp(-Math.max(-MOST, Math.min(MOST, y)) * rate)), ease }
}
export type Pair = readonly [Point, Point]
export function pinched(camera: Camera, before: Pair, after: Pair): Camera {
  const middle = ([a, b]: Pair) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const apart = ([a, b]: Pair) => Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1)
  const [from, to] = [middle(before), middle(after)]
  return panned(zoomedAt(camera, from, apart(after) / apart(before)), to.x - from.x, to.y - from.y)
}
export function showing(camera: Camera, what: Box, room: Box): Camera {
  const { x, y, w, h } = boxOnScreen(camera, what)
  const into = (low: number, high: number, from: number, to: number) =>
    low < from ? from - low : high > to ? to - high : 0
  return panned(camera, into(x, x + w, room.x, room.x + room.w), into(y, y + h, room.y, room.y + room.h))
}
