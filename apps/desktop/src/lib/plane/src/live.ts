import { getStrokeOutlinePoints } from 'perfect-freehand'
import type { InkPoint, InkStroke } from '@orden/markdown/canvas'
import type { Box, Point } from './geometry'
import { bent, between, coarseStep, INK_STYLES, type InkStyle, outlineOf, ribbon, ribbons, STEP, traceInk } from './ink'

type Laid = Parameters<typeof getStrokeOutlinePoints>[0][number]
interface Flow {
  from: InkPoint | null
  over: number
  last: Laid | null
  run: number
  begun: boolean
}
interface Piece {
  path: Path2D
  box: Box
}
export const CHUNK = 64
const OVERLAP = 2
const ROOM = 12
const fresh = (): Flow => ({ from: null, over: 0, last: null, run: 0, begun: false })
export function union(one: Box | null, other: Box | null): Box | null {
  if (!one || !other) return one ?? other
  const x = Math.min(one.x, other.x)
  const y = Math.min(one.y, other.y)
  return {
    x,
    y,
    width: Math.max(one.x + one.width, other.x + other.width) - x,
    height: Math.max(one.y + one.height, other.y + other.height) - y,
  }
}
const meets = (one: Box, other: Box): boolean =>
  one.x <= other.x + other.width &&
  other.x <= one.x + one.width &&
  one.y <= other.y + other.height &&
  other.y <= one.y + one.height
function pieceOf(ring: readonly Point[]): Piece | null {
  const [first] = ring
  if (!first || ring.length < 3) return null
  let left = first.x
  let right = first.x
  let top = first.y
  let bottom = first.y
  for (const at of ring) {
    if (at.x < left) left = at.x
    if (at.x > right) right = at.x
    if (at.y < top) top = at.y
    if (at.y > bottom) bottom = at.y
  }
  const path = new Path2D()
  traceInk(ring, path)
  return { path, box: { x: left, y: top, width: right - left, height: bottom - top } }
}
export class LiveInk {
  #stroke: InkStroke | null = null
  #taken = 0
  #flow = fresh()
  #laid: Laid[] = []
  #nibbed: InkPoint[] = []
  #baked = 0
  #pieces: Piece[] = []
  #tail: Piece | null = null
  outlined = 0
  get stroke(): InkStroke | null {
    return this.#stroke
  }
  get box(): Box | null {
    return this.#pieces.reduce<Box | null>((all, one) => union(all, one.box), this.#tail?.box ?? null)
  }
  clear() {
    this.#stroke = null
    this.#taken = 0
    this.#flow = fresh()
    this.#laid = []
    this.#nibbed = []
    this.#baked = 0
    this.#pieces = []
    this.#tail = null
  }
  follow(stroke: InkStroke, ahead: readonly InkPoint[] = []): Box | null {
    let dirty: Box | null = null
    if (!this.#grew(stroke)) {
      dirty = this.box
      this.clear()
    }
    this.#stroke = stroke
    this.outlined = 0
    const was = this.#tail?.box ?? null
    this.#take(stroke)
    dirty = union(dirty, this.#bake(stroke))
    this.#tail = this.#tailOf(stroke, ahead)
    return union(union(dirty, was), this.#tail?.box ?? null)
  }
  over(box: Box): Path2D {
    const path = new Path2D()
    for (const piece of this.#pieces) if (meets(piece.box, box)) path.addPath(piece.path)
    if (this.#tail) path.addPath(this.#tail.path)
    return path
  }
  #grew(stroke: InkStroke): boolean {
    const was = this.#stroke
    if (!was) return true
    const known = was.points.length
    return (
      was.tool === stroke.tool &&
      was.size === stroke.size &&
      was.color === stroke.color &&
      was.opacity === stroke.opacity &&
      stroke.points.length >= known &&
      stroke.points[0] === was.points[0] &&
      stroke.points[known - 1] === was.points[known - 1]
    )
  }
  #take(stroke: InkStroke) {
    const { points, size } = stroke
    const style = INK_STYLES[stroke.tool]
    const most = coarseStep(size)
    while (this.#taken + 1 < points.length) {
      const at = this.#taken++
      const to = points[at]
      if (!to) continue
      const from = points[at - 1]
      if (from) bent(points[at - 2], from, to, points[at + 1], most, (point) => this.#enter(point, style, size))
      this.#enter(to, style, size)
    }
  }
  #enter(point: InkPoint, style: InkStyle, size: number) {
    if (ribbons(style)) this.#nibbed.push(point)
    else entered(this.#flow, point, style.streamline, size, this.#laid)
  }
  #bake(stroke: InkStroke): Box | null {
    const style = INK_STYLES[stroke.tool]
    const taper = taperOf(stroke, style)
    let dirty: Box | null = null
    if (ribbons(style)) {
      while (this.#nibbed.length - this.#baked > CHUNK + OVERLAP) {
        dirty = union(
          dirty,
          this.#keep(ribbon(this.#nibbed.slice(this.#baked, this.#baked + CHUNK + 1), stroke.size, style)),
        )
        this.#baked += CHUNK
      }
      return dirty
    }
    const end = this.#laid[this.#laid.length - 1]?.runningLength ?? 0
    for (;;) {
      const to = this.#baked + CHUNK
      const at = this.#laid[to]
      if (!at || at.runningLength < taper || end - at.runningLength < taper + ROOM) return dirty
      const from = Math.max(0, this.#baked - OVERLAP)
      dirty = union(dirty, this.#keep(outlined(this.#laid.slice(from, to + 1), stroke, style, from === 0, false)))
      this.#baked = to
    }
  }
  #keep(ring: readonly Point[]): Box | null {
    this.outlined += ring.length
    const piece = pieceOf(ring)
    if (piece) this.#pieces.push(piece)
    return piece?.box ?? null
  }
  #tailOf(stroke: InkStroke, ahead: readonly InkPoint[]): Piece | null {
    const { points, size } = stroke
    const style = INK_STYLES[stroke.tool]
    const known = points.length
    const left = [points[known - 3], points[known - 2], points[known - 1], ...ahead]
    if (known + ahead.length < 3) {
      const ring = outlineOf({ ...stroke, points: [...points, ...ahead] }, false)
      this.outlined += ring.length
      return pieceOf(ring) ?? this.#dot(stroke)
    }
    const flow = { ...this.#flow }
    const laid: Laid[] = []
    const nibbed: InkPoint[] = []
    const most = coarseStep(size)
    const enter = (point: InkPoint) => {
      if (ribbons(style)) nibbed.push(point)
      else entered(flow, point, style.streamline, size, laid)
    }
    for (let one = 2; one < left.length; one++) {
      const to = left[one]
      const from = left[one - 1]
      if (!to) continue
      if (from) bent(left[one - 2], from, to, left[one + 1], most, enter)
      enter(to)
    }
    const ring = !ribbons(style)
      ? this.#tailRing(stroke, style, flow, laid, ahead)
      : ribbon([...this.#nibbed.slice(this.#baked), ...nibbed], size, style)
    this.outlined += ring.length
    return pieceOf(ring) ?? this.#dot(stroke)
  }
  #dot(stroke: InkStroke): Piece | null {
    if (this.#pieces.length) return null
    return pieceOf(outlineOf({ ...stroke, points: stroke.points.slice(0, 1) }, false))
  }
  #tailRing(
    stroke: InkStroke,
    style: InkStyle,
    flow: Flow,
    more: Laid[],
    ahead: readonly InkPoint[],
  ): readonly Point[] {
    if (flow.from) laidAt(flow, flow.from, style.streamline, stroke.size, more, true)
    const from = Math.max(0, this.#baked - OVERLAP)
    const row = [...this.#laid.slice(from), ...more]
    if (row.length < 3) return outlineOf({ ...stroke, points: [...stroke.points, ...ahead] }, false)
    const [first, second] = row
    if (from === 0 && first && second) row[0] = { ...first, vector: second.vector }
    return outlined(row, stroke, style, from === 0, true)
  }
}
const taperOf = (stroke: InkStroke, style: InkStyle): number => (style.taper * stroke.size) / style.size
function outlined(row: Laid[], stroke: InkStroke, style: InkStyle, starts: boolean, ends: boolean): Point[] {
  const taper = taperOf(stroke, style)
  const ring = getStrokeOutlinePoints(row, {
    size: stroke.size,
    thinning: style.thinning,
    smoothing: style.smoothing,
    streamline: style.streamline,
    simulatePressure: false,
    last: false,
    start: starts && taper ? { taper } : { cap: true },
    end: ends && taper ? { taper } : { cap: true },
  })
  return ring.map(([x, y]) => ({ x, y }))
}
function entered(flow: Flow, point: InkPoint, streamline: number, size: number, out: Laid[]) {
  const from = flow.from
  flow.from = point
  if (!from) {
    flow.last = {
      point: [point.x, point.y],
      pressure: point.pressure,
      vector: [1, 1],
      distance: 0,
      runningLength: 0,
    }
    out.push(flow.last)
    return
  }
  const span = Math.hypot(point.x - from.x, point.y - from.y)
  if (span === 0) return
  for (let at = STEP - flow.over; at < span; at += STEP) {
    laidAt(flow, between(from, point, at / span), streamline, size, out, false)
  }
  flow.over = (flow.over + span) % STEP
}
function laidAt(flow: Flow, point: InkPoint, streamline: number, size: number, out: Laid[], ends: boolean) {
  const last = flow.last
  if (!last) return
  const ease = 0.15 + (1 - streamline) * 0.85
  const [lastX, lastY] = last.point
  const x = lastX + (point.x - lastX) * ease
  const y = lastY + (point.y - lastY) * ease
  if (x === lastX && y === lastY) return
  const away = Math.hypot(x - lastX, y - lastY)
  flow.run += away
  if (!ends && !flow.begun) {
    if (flow.run < size) return
    flow.begun = true
  }
  flow.last = {
    point: [x, y],
    pressure: point.pressure,
    vector: [(lastX - x) / away, (lastY - y) / away],
    distance: away,
    runningLength: flow.run,
  }
  out.push(flow.last)
  const [first, second] = out
  if (out.length === 2 && first && second && first.runningLength === 0) first.vector = second.vector
}
