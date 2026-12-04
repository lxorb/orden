import type { InkPoint, InkStroke } from '@orden/markdown/canvas'
import { type Box, LiveInk, type Paintable, paintLive, type Palette, plain, union, wipe } from '../../plane/src/api'
import { BLEED, type Shelf, SIDE, type Surface, TILE } from './tiles'

const SPARE = 6
interface Held {
  across: number
  down: number
  surface: Surface
}
export class LiveTiles {
  readonly ink = new LiveInk()
  readonly #shelf: Shelf
  readonly #scale: number
  #held = new Map<string, Held>()
  #spare: Surface[] = []
  #palette: Palette | null = null
  cleared = 0
  constructor(shelf: Shelf, scale: number) {
    this.#shelf = shelf
    this.#scale = scale
  }
  draw(stroke: InkStroke, ahead: readonly InkPoint[], palette: Palette) {
    let dirty = this.ink.follow(stroke, ahead)
    if (palette !== this.#palette && this.#palette) dirty = union(dirty, this.ink.box)
    this.#palette = palette
    if (!dirty) return
    const path = this.ink.over(dirty)
    this.#over(dirty, (ctx, patch) => {
      ctx.save()
      ctx.beginPath()
      ctx.rect(patch.x, patch.y, patch.width, patch.height)
      ctx.clip()
      ctx.setTransform(this.#scale, 0, 0, this.#scale, patch.left, patch.top)
      paintLive(ctx, stroke, path, palette)
      ctx.restore()
      plain(ctx)
    })
  }
  clear() {
    this.ink.clear()
    for (const { surface } of this.#held.values()) this.#free(surface)
    this.#held.clear()
  }
  remove() {
    this.clear()
    this.#shelf.remove()
  }
  #free(surface: Surface) {
    this.#shelf.drop(surface)
    if (this.#spare.length >= SPARE) return
    wipe(surface.context, SIDE, SIDE)
    this.#spare.push(surface)
  }
  #at(across: number, down: number): Surface | null {
    const key = `${across},${down}`
    const held = this.#held.get(key)
    if (held) return held.surface
    const surface = this.#spare.pop() ?? this.#shelf.make()
    if (!surface) return null
    this.#held.set(key, { across, down, surface })
    this.#shelf.put(surface, across, down)
    return surface
  }
  #over(
    box: Box,
    paint: (
      ctx: Paintable,
      patch: { x: number; y: number; width: number; height: number; left: number; top: number },
    ) => void,
  ) {
    const scale = this.#scale
    const left = Math.floor(box.x * scale) - 2
    const top = Math.floor(box.y * scale) - 2
    const right = Math.ceil((box.x + box.width) * scale) + 2
    const bottom = Math.ceil((box.y + box.height) * scale) + 2
    const first = (one: number) => Math.floor((one - BLEED) / TILE)
    const last = (one: number) => Math.floor((one + BLEED) / TILE)
    for (let across = first(left); across <= last(right); across++) {
      for (let down = first(top); down <= last(bottom); down++) {
        const ctx = this.#at(across, down)?.context
        if (!ctx) continue
        const x = Math.max(0, left - across * TILE + BLEED)
        const y = Math.max(0, top - down * TILE + BLEED)
        const width = Math.min(SIDE, right - across * TILE + BLEED) - x
        const height = Math.min(SIDE, bottom - down * TILE + BLEED) - y
        if (width <= 0 || height <= 0) continue
        plain(ctx)
        ctx.clearRect(x, y, width, height)
        this.cleared += width * height
        paint(ctx, { x, y, width, height, left: BLEED - across * TILE, top: BLEED - down * TILE })
      }
    }
  }
}
