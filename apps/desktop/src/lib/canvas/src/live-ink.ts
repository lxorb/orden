import type { InkPoint, InkStroke } from '@orden/markdown/canvas'
import { type Box, Outline, overlaps, type Piece, traceInk, union } from '../../plane/src/api'

export class LiveInk {
  stroke: InkStroke | null = null
  readonly #paths = new WeakMap<Piece, Path2D>()
  #outline: Outline | null = null
  #tip: InkPoint | undefined
  get box(): Box | null {
    return this.#outline?.box ?? null
  }
  goesOnIn({ points, color }: InkStroke): boolean {
    const own = this.stroke
    return !!own && own.color === color && own.points[0] === points[0] && !!this.#outline?.grows(points)
  }
  follow(stroke: InkStroke | null): Box | null {
    const was = this.#outline
    const grows = stroke && this.goesOnIn(stroke)
    const tip = this.#tip
    this.stroke = stroke
    this.#tip = stroke?.points.at(-1)
    if (grows) return tip === this.#tip ? null : (was?.follow(stroke.points) ?? null)
    this.#outline = stroke && new Outline(stroke)
    return union(was?.box ?? null, (stroke && this.#outline?.follow(stroke.points)) ?? null)
  }
  over(box: Box): Path2D {
    const path = new Path2D()
    for (const piece of this.#outline?.pieces ?? []) {
      if (piece.box && overlaps(piece.box, box)) path.addPath(this.#pathOf(piece))
    }
    return path
  }
  #pathOf(piece: Piece): Path2D {
    const held = this.#paths.get(piece)
    if (held) return held
    const path = new Path2D()
    traceInk(piece.rings, path)
    this.#paths.set(piece, path)
    return path
  }
}
