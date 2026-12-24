import type { InkPoint, InkStroke } from '@orden/markdown/canvas'
import { type Box, grown, LiveInk, paintLive, type Palette, plain, union } from '../../plane/src/api'
import { cellsUnder, keyOf } from './ink-grid'
import { BLEED, patchOn, type Shelf, type Surface, Surfaces, TILE } from './tiles'

const ROOM = 2
export class LiveTiles {
  readonly ink = new LiveInk()
  readonly #surfaces: Surfaces
  readonly #scale: number
  readonly #held = new Map<number, Surface>()
  #palette: Palette | null = null
  constructor(shelf: Shelf, scale: number) {
    this.#surfaces = new Surfaces(shelf)
    this.#scale = scale
  }
  draw(stroke: InkStroke, ahead: readonly InkPoint[], palette: Palette) {
    let dirty = this.ink.follow(stroke, ahead)
    if (palette !== this.#palette && this.#palette) dirty = union(dirty, this.ink.box)
    this.#palette = palette
    if (dirty) this.#over(dirty, stroke, palette)
  }
  clear() {
    this.ink.clear()
    for (const surface of this.#held.values()) this.#surfaces.give(surface)
    this.#held.clear()
  }
  remove() {
    this.clear()
    this.#surfaces.shelf.remove()
  }
  #over(dirty: Box, stroke: InkStroke, palette: Palette) {
    const path = this.ink.over(dirty)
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
