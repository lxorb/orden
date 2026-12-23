import { drawnUnit, type InkPoint, type InkStroke } from '@orden/markdown/canvas'
import { around, type Box, type Point, union } from './geometry'
import { INK_STYLES, type InkStyle, outlineLaid, outlineOf, ribbon, ribbons, taperOf, traceInk } from './ink'
import { coarseStep, ended, entered, type Flow, flowing, type Laid, reached } from './laid'

interface Piece {
  path: Path2D
  box: Box
}
interface Row {
  flow: Flow
  laid: Laid[]
  nibbed: InkPoint[]
}
export const CHUNK = 64
const OVERLAP = 2
const ROOM = 12
const meets = (one: Box, other: Box): boolean =>
  one.x <= other.x + other.width &&
  other.x <= one.x + one.width &&
  one.y <= other.y + other.height &&
  other.y <= one.y + one.height
function pieceOf(ring: readonly Point[]): Piece | null {
  const box = ring.length < 3 ? null : around(ring)
  if (!box) return null
  const path = new Path2D()
  traceInk(ring, path)
  return { path, box }
}
const rowOf = (stroke: InkStroke): Row => ({
  flow: flowing(stroke, INK_STYLES[stroke.tool].streamline),
  laid: [],
  nibbed: [],
})
function lay(row: Row, stroke: InkStroke, points: readonly InkPoint[], from: number, to: number) {
  const nib = ribbons(INK_STYLES[stroke.tool])
  const most = coarseStep(stroke.size, drawnUnit(stroke.unit))
  for (let at = from; at < to; at++) {
    reached(points, at, most, (point) => {
      if (nib) row.nibbed.push(point)
      else entered(row.flow, point, row.laid)
    })
  }
}
export class LiveInk {
  #stroke: InkStroke | null = null
  #row: Row | null = null
  #taken = 0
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
    this.#row = null
    this.#taken = 0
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
    const row = (this.#row ??= rowOf(stroke))
    const known = Math.max(this.#taken, stroke.points.length - 1)
    lay(row, stroke, stroke.points, this.#taken, known)
    this.#taken = known
    dirty = union(dirty, this.#bake(stroke, row))
    this.#tail = this.#outlined(this.#tailOf(stroke, row, ahead))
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
      stroke.points[known - 2] === was.points[known - 2]
    )
  }
  #outlined(ring: readonly Point[]): Piece | null {
    this.outlined += ring.length
    return pieceOf(ring)
  }
  #bake(stroke: InkStroke, { laid, nibbed }: Row): Box | null {
    const style = INK_STYLES[stroke.tool]
    let dirty: Box | null = null
    while (ribbons(style) ? nibbed.length - this.#baked > CHUNK + OVERLAP : this.#settled(stroke, style, laid)) {
      const to = this.#baked + CHUNK
      const from = Math.max(0, this.#baked - OVERLAP)
      const piece = this.#outlined(
        ribbons(style)
          ? ribbon(nibbed.slice(from, to + OVERLAP + 1), stroke.size, style)
          : outlineLaid(laid.slice(from, to + 1), stroke, style, from === 0, false),
      )
      if (piece) this.#pieces.push(piece)
      dirty = union(dirty, piece?.box ?? null)
      this.#baked = to
    }
    return dirty
  }
  #settled(stroke: InkStroke, style: InkStyle, laid: readonly Laid[]): boolean {
    const at = laid[this.#baked + CHUNK]?.runningLength
    const end = laid.at(-1)?.runningLength ?? 0
    const taper = taperOf(stroke, style)
    return at !== undefined && at >= taper && end - at >= taper + ROOM
  }
  #tailOf(stroke: InkStroke, row: Row, ahead: readonly InkPoint[]): readonly Point[] {
    const points = [...stroke.points.slice(-3), ...ahead]
    if (points.length < 3) return outlineOf({ ...stroke, points })
    const style = INK_STYLES[stroke.tool]
    const more: Row = { flow: { ...row.flow }, laid: [], nibbed: [] }
    lay(more, stroke, points, points.length - ahead.length - 1, points.length)
    const from = Math.max(0, this.#baked - OVERLAP)
    if (ribbons(style)) return ribbon([...row.nibbed.slice(from), ...more.nibbed], stroke.size, style)
    return outlineLaid(ended(more.flow, [...row.laid.slice(from), ...more.laid]), stroke, style, from === 0, true)
  }
}
