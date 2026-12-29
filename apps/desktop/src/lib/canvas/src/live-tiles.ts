import type { InkStroke } from '@orden/markdown/canvas'
import {
  type Box,
  cellsUnder,
  grown,
  keyOf,
  Outline,
  overlaps,
  paintLive,
  type Palette,
  type Piece,
  plain,
  traceInk,
  union,
} from '../../plane/src/api'
import { BLEED, patchOn, type Shelf, type Surface, Surfaces, TILE } from './tiles'

const ROOM = 2
export class LiveTiles {
  readonly #surfaces: Surfaces
  readonly #scale: number
  readonly #held = new Map<number, Surface>()
  readonly #paths = new WeakMap<Piece, Path2D>()
  #palette: Palette | null = null
  #outline: Outline | null = null
  #colour = ''
  constructor(shelf: Shelf, scale: number) {
    this.#surfaces = new Surfaces(shelf)
    this.#scale = scale
  }
  get drawing(): boolean {
    return this.#outline !== null
  }
  draw(stroke: InkStroke, palette: Palette) {
    const held = this.#outline
    const same = held?.grows(stroke.points) && palette === this.#palette && stroke.color === this.#colour
    const outline = same ? held : new Outline(stroke)
    const was = same ? null : (held?.box ?? null)
    this.#outline = outline
    this.#palette = palette
    this.#colour = stroke.color
    const dirty = union(was, outline.follow(stroke.points))
    if (dirty) this.#over(dirty, outline, stroke, palette)
  }
  clear() {
    this.#outline = null
    for (const surface of this.#held.values()) this.#surfaces.give(surface)
    this.#held.clear()
  }
  remove() {
    this.clear()
    this.#surfaces.shelf.remove()
  }
  #pathOf(piece: Piece): Path2D {
    const held = this.#paths.get(piece)
    if (held) return held
    const path = new Path2D()
    traceInk(piece.rings, path)
    this.#paths.set(piece, path)
    return path
  }
  #over(dirty: Box, outline: Outline, stroke: InkStroke, palette: Palette) {
    const path = new Path2D()
    for (const piece of outline.pieces) if (piece.box && overlaps(piece.box, dirty)) path.addPath(this.#pathOf(piece))
    const scale = this.#scale
    cellsUnder(grown(dirty, (ROOM + BLEED) / scale), TILE / scale).each((across, down) => {
      const key = keyOf(across, down)
      const patch = patchOn({ across, down }, scale, dirty, ROOM)
      const surface = patch && (this.#held.get(key) ?? this.#surfaces.take({ across, down }))
      if (!surface) return
      this.#held.set(key, surface)
      const { context: ctx } = surface
      const { x, y, width, height } = patch
      plain(ctx)
      ctx.clearRect(x, y, width, height)
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, y, width, height)
      ctx.clip()
      ctx.setTransform(scale, 0, 0, scale, BLEED - across * TILE, BLEED - down * TILE)
      paintLive(ctx, stroke, path, palette)
      ctx.restore()
      plain(ctx)
    })
  }
}
