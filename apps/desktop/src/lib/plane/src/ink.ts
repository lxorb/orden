import type { Felt, Reported, Stylus } from './contacts'
import { between, coarse, smoothed } from './curve'
import { decimalsOf, drawnUnit, freshId, type InkPoint, type InkStroke, roundedTo } from '@orden/markdown/canvas'
import {
  around,
  awayFromSegment,
  type Box,
  centreOf,
  cornersOf,
  grown,
  insidePolygon,
  type Point,
  spotIn,
  within,
} from './geometry'
import { INK_STYLES } from './styles'

export function inkOpacity(stroke: InkStroke): number {
  return stroke.opacity ?? INK_STYLES[stroke.tool].opacity
}
const MIDDLE = 0.5
export function forceOf(reported: number, gain: number): number {
  if (!(reported > 0)) return MIDDLE
  return Math.min(1, reported ** gain)
}
const NEARLY_FLAT = 1e-6
const DEGREES = 180 / Math.PI
export function tiltOf(event: Felt): { tiltX: number; tiltY: number } {
  if (event.tiltX !== 0 || event.tiltY !== 0) return { tiltX: event.tiltX, tiltY: event.tiltY }
  const up = event.altitudeAngle
  if (typeof up !== 'number' || up >= Math.PI / 2) return { tiltX: 0, tiltY: 0 }
  const round = event.azimuthAngle ?? 0
  const tan = Math.tan(Math.max(up, NEARLY_FLAT))
  const degrees = (radians: number) => Math.round(radians * DEGREES) || 0
  return {
    tiltX: degrees(Math.atan(Math.cos(round) / tan)),
    tiltY: degrees(Math.atan(Math.sin(round) / tan)),
  }
}
const LEVEL = { tiltX: 0, tiltY: 0 }
export function penFelt(
  event: Reported & Felt,
  { flat, gain }: Pick<Stylus, 'flat' | 'gain'>,
): { pressure: number; tiltX: number; tiltY: number } {
  if (event.pointerType !== 'pen') return { pressure: forceOf(event.pressure, 1), ...LEVEL }
  return { pressure: forceOf(flat ? 0 : event.pressure, gain), ...tiltOf(event) }
}
export interface InkSink {
  moveTo(x: number, y: number): void
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void
  closePath(): void
}
export function traceInk(rings: readonly (readonly Point[])[], sink: InkSink): void {
  for (const ring of rings) traceRing(ring, sink)
}
function traceRing(ring: readonly Point[], sink: InkSink) {
  const count = ring.length
  if (count < 3) return
  const first = ring[0]
  const last = ring[count - 1]
  if (!first || !last) return
  sink.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2)
  for (let one = 0; one < count; one++) {
    const at = ring[one]
    const next = ring[(one + 1) % count]
    if (!at || !next) continue
    sink.quadraticCurveTo(at.x, at.y, (at.x + next.x) / 2, (at.y + next.y) / 2)
  }
  sink.closePath()
}
export function inkPath(rings: readonly (readonly Point[])[], unit?: number): string {
  const out: string[] = []
  const decimals = decimalsOf(unit)
  const round = (value: number) => roundedTo(value, decimals)
  traceInk(rings, {
    moveTo: (x, y) => out.push(`M${round(x)} ${round(y)}`),
    quadraticCurveTo: (cx, cy, x, y) => out.push(`Q${round(cx)} ${round(cy)} ${round(x)} ${round(y)}`),
    closePath: () => out.push('Z'),
  })
  return out.join(' ')
}
const boxes = new WeakMap<InkStroke, Box>()
export function strokeBox(stroke: InkStroke): Box {
  const held = boxes.get(stroke)
  if (held) return held
  const box = measured(stroke)
  boxes.set(stroke, box)
  return box
}
function measured(stroke: InkStroke): Box {
  const box = around(smoothed(stroke.points, coarse(stroke.size, drawnUnit(stroke.unit))))
  return box ? grown(box, stroke.size) : { x: 0, y: 0, width: 0, height: 0 }
}
export function nearStroke(stroke: InkStroke, point: Point, reach: number): boolean {
  const room = reach + stroke.size / 2
  if (!within(grown(strokeBox(stroke), room), point)) return false
  const points = stroke.points
  if (points.length === 1) {
    const only = points[0]
    return !!only && Math.hypot(point.x - only.x, point.y - only.y) <= room
  }
  for (let one = 1; one < points.length; one++) {
    const from = points[one - 1]
    const to = points[one]
    if (from && to && awayFromSegment(point, from, to) <= room) return true
  }
  return false
}
function underCircle(from: Point, to: Point, centre: Point, radius: number): { enters: number; leaves: number } | null {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const fx = from.x - centre.x
  const fy = from.y - centre.y
  const a = dx * dx + dy * dy
  const c = fx * fx + fy * fy - radius * radius
  if (a === 0) return c <= 0 ? { enters: 0, leaves: 1 } : null
  const b = fx * dx + fy * dy
  const root = b * b - a * c
  if (root <= 0) return null
  const enters = (-b - Math.sqrt(root)) / a
  const leaves = (-b + Math.sqrt(root)) / a
  if (leaves <= 0 || enters >= 1) return null
  return { enters: Math.max(0, enters), leaves: Math.min(1, leaves) }
}
export function rubbedPath(from: Point, to: Point, reach: number): Point[] {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const step = Math.max(reach, MIN_REACH) / 2
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / step))
  return Array.from({ length: steps }, (_unused, step) =>
    step + 1 === steps ? to : { x: from.x + (dx * (step + 1)) / steps, y: from.y + (dy * (step + 1)) / steps },
  )
}
const HAND_SLACK = 2
export function rubbedBetween(
  before: { at: Point; screen: Point },
  now: { at: Point; screen: Point },
  scale: number,
  reach: number,
): Point[] {
  const onPlane = Math.hypot(now.at.x - before.at.x, now.at.y - before.at.y) * scale
  const onScreen = Math.hypot(now.screen.x - before.screen.x, now.screen.y - before.screen.y)
  return onPlane > onScreen + HAND_SLACK ? [now.at] : rubbedPath(before.at, now.at, reach)
}
const MIN_REACH = 0.01
export function erased(stroke: InkStroke, at: Point, reach: number): InkStroke[] {
  const room = reach + stroke.size / 2
  const [only] = stroke.points
  if (only && stroke.points.length === 1) {
    return Math.hypot(only.x - at.x, only.y - at.y) <= room ? [] : [stroke]
  }
  const pieces: InkPoint[][] = []
  let piece: InkPoint[] = []
  let touched = false
  for (let one = 1; one < stroke.points.length; one++) {
    const from = stroke.points[one - 1]
    const to = stroke.points[one]
    if (!from || !to) continue
    const under = underCircle(from, to, at, room)
    if (!under) {
      if (!piece.length) piece.push(from)
      piece.push(to)
      continue
    }
    touched = true
    if (under.enters > 0) {
      if (!piece.length) piece.push(from)
      piece.push(between(from, to, under.enters))
    }
    if (piece.length > 1) pieces.push(piece)
    piece = under.leaves < 1 ? [between(from, to, under.leaves), to] : []
  }
  if (piece.length > 1) pieces.push(piece)
  if (!touched) return [stroke]
  return pieces.map((points, index) => ({
    ...stroke,
    id: index === 0 ? stroke.id : freshId(),
    points: retimed(points),
  }))
}
function retimed(points: readonly InkPoint[]): InkPoint[] {
  const [first] = points
  if (!first) return []
  return points.map((point) => ({ ...point, t: point.t - first.t }))
}
export function strokesInLasso(strokes: readonly InkStroke[], lasso: readonly Point[], partly = false): string[] {
  if (lasso.length < 3) return []
  return strokes
    .filter((stroke) =>
      partly
        ? stroke.points.some((point) => insidePolygon(lasso, point))
        : stroke.points.every((point) => insidePolygon(lasso, point)),
    )
    .map((stroke) => stroke.id)
}
export function cardsInLasso(
  nodes: readonly ({ id: string } & Box)[],
  lasso: readonly Point[],
  partly = false,
): string[] {
  if (lasso.length < 3) return []
  return nodes
    .filter((node) => (partly ? [centreOf(node)] : cornersOf(node)).every((spot) => insidePolygon(lasso, spot)))
    .map((node) => node.id)
}
export interface InkTransform {
  dx: number
  dy: number
  sx: number
  sy: number
  turn: number
  about: Point
}
const STILL: InkTransform = { dx: 0, dy: 0, sx: 1, sy: 1, turn: 0, about: { x: 0, y: 0 } }
export function transformed(stroke: InkStroke, how: Partial<InkTransform>): InkStroke {
  const by = { ...STILL, ...how }
  const cos = Math.cos(by.turn)
  const sin = Math.sin(by.turn)
  const scale = Math.min(Math.abs(by.sx), Math.abs(by.sy))
  return {
    ...stroke,
    size: stroke.size * scale,
    ...(scale === 1 ? {} : { unit: (stroke.unit ?? 1) * scale }),
    points: stroke.points.map((point) => {
      const x = (point.x - by.about.x) * by.sx
      const y = (point.y - by.about.y) * by.sy
      return {
        ...point,
        x: by.about.x + x * cos - y * sin + by.dx,
        y: by.about.y + x * sin + y * cos + by.dy,
      }
    }),
  }
}
const STRAIGHT = 0.06
const CLOSED = 0.22
const ROUND = 0.08
export type Assisted = 'line' | 'ellipse' | 'rectangle'
export function assisted(stroke: InkStroke): Assisted | null {
  const points = stroke.points
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last || points.length < 6) return null
  const box = strokeBox(stroke)
  const across = box.width - 2 * stroke.size
  const down = box.height - 2 * stroke.size
  const span = Math.hypot(across, down)
  if (span < stroke.size * 4) return null
  const ends = Math.hypot(last.x - first.x, last.y - first.y)
  if (ends > span * CLOSED) {
    let worst = 0
    for (const point of points) worst = Math.max(worst, awayFromSegment(point, first, last))
    return worst <= ends * STRAIGHT ? 'line' : null
  }
  const middle = centreOf(box)
  const radii = points.map((point) => Math.hypot(point.x - middle.x, point.y - middle.y))
  const mean = radii.reduce((sum, one) => sum + one, 0) / radii.length
  if (mean === 0) return null
  const spread = Math.sqrt(radii.reduce((sum, one) => sum + (one - mean) ** 2, 0) / radii.length) / mean
  return spread <= ROUND ? 'ellipse' : 'rectangle'
}
const SIDES = 64
export function tidyShape(stroke: InkStroke, shape: Assisted): InkStroke {
  const inner = grown(strokeBox(stroke), -stroke.size)
  const first = stroke.points[0]
  const last = stroke.points[stroke.points.length - 1]
  const span = last?.t ?? 0
  const at = (points: Point[]): InkStroke => ({
    ...stroke,
    points: points.map(({ x, y }, index) => ({
      x,
      y,
      pressure: 0.6,
      tiltX: 0,
      tiltY: 0,
      t: Math.round((span * index) / Math.max(1, points.length - 1)),
    })),
  })
  switch (shape) {
    case 'line':
      return first && last ? at([first, last]) : stroke
    case 'rectangle':
      return at([...cornersOf(inner), spotIn(inner, 0, 0)])
    case 'ellipse':
      return at(
        Array.from({ length: SIDES + 1 }, (_, one) => {
          const angle = (one / SIDES) * Math.PI * 2
          return spotIn(inner, (1 + Math.cos(angle)) / 2, (1 + Math.sin(angle)) / 2)
        }),
      )
  }
}
