import type { InkStroke } from '@orden/markdown/canvas'
import { type Box, strokeBox } from '../../plane/src/api'
import { hunksOf } from '@orden/markdown/canvas-merge'

const CELL = 256
const SPAN = 2 ** 21
const HALF = 2 ** 20
function cellOf(value: number): number {
  return Math.max(-HALF, Math.min(HALF - 1, Math.floor(value / CELL)))
}
const keyOf = (across: number, down: number): number => (across + HALF) * SPAN + (down + HALF)
const MOST_CELLS = 1024
const cellsUnder = (box: Box): number =>
  (cellOf(box.x + box.width) - cellOf(box.x) + 1) * (cellOf(box.y + box.height) - cellOf(box.y) + 1)
const meets = (its: Box, box: Box): boolean =>
  its.x < box.x + box.width && box.x < its.x + its.width && its.y < box.y + box.height && box.y < its.y + its.height
export class InkGrid {
  #cells = new Map<number, Set<InkStroke>>()
  readonly #wide = new Set<InkStroke>()
  #under(box: Box, visit: (key: number) => void) {
    const left = cellOf(box.x)
    const right = cellOf(box.x + box.width)
    const top = cellOf(box.y)
    const bottom = cellOf(box.y + box.height)
    for (let across = left; across <= right; across++) {
      for (let down = top; down <= bottom; down++) visit(keyOf(across, down))
    }
  }
  add(stroke: InkStroke) {
    if (cellsUnder(strokeBox(stroke)) > MOST_CELLS) {
      this.#wide.add(stroke)
      return
    }
    this.#under(strokeBox(stroke), (key) => {
      const cell = this.#cells.get(key)
      if (cell) cell.add(stroke)
      else this.#cells.set(key, new Set([stroke]))
    })
  }
  remove(stroke: InkStroke) {
    this.#wide.delete(stroke)
    if (cellsUnder(strokeBox(stroke)) > MOST_CELLS) return
    this.#under(strokeBox(stroke), (key) => {
      const cell = this.#cells.get(key)
      if (!cell) return
      cell.delete(stroke)
      if (!cell.size) this.#cells.delete(key)
    })
  }
  near(box: Box): InkStroke[] {
    const out: InkStroke[] = []
    const left = cellOf(box.x)
    const top = cellOf(box.y)
    if (cellsUnder(box) > MOST_CELLS) {
      for (const cell of this.#cells.values()) {
        for (const stroke of cell) if (meets(strokeBox(stroke), box)) out.push(stroke)
      }
      for (const stroke of this.#wide) if (meets(strokeBox(stroke), box)) out.push(stroke)
      return [...new Set(out)]
    }
    this.#under(box, (key) => {
      const cell = this.#cells.get(key)
      if (!cell) return
      const across = Math.floor(key / SPAN) - HALF
      const down = (key % SPAN) - HALF
      for (const stroke of cell) {
        const its = strokeBox(stroke)
        if (!meets(its, box)) continue
        const firstAcross = Math.max(left, cellOf(its.x))
        const firstDown = Math.max(top, cellOf(its.y))
        if (firstAcross === across && firstDown === down) out.push(stroke)
      }
    })
    for (const stroke of this.#wide) if (meets(strokeBox(stroke), box)) out.push(stroke)
    return out
  }
}
export function grewFrom(was: readonly InkStroke[], now: readonly InkStroke[]): boolean {
  if (now.length < was.length) return false
  for (let one = 0; one < was.length; one++) if (was[one] !== now[one]) return false
  return true
}
export function changed(
  was: readonly InkStroke[],
  now: readonly InkStroke[],
): { gone: InkStroke[]; added: InkStroke[] } {
  if (grewFrom(was, now)) return { gone: [], added: now.slice(was.length) }
  const hunks = hunksOf(was, now)
  const before = hunks.flatMap((hunk) => hunk.was)
  const after = hunks.flatMap((hunk) => hunk.is)
  const had = new Set(before)
  const has = new Set(after)
  return {
    gone: before.filter((stroke) => !has.has(stroke)),
    added: after.filter((stroke) => !had.has(stroke)),
  }
}
export class InkIndex {
  #ink: readonly InkStroke[] = []
  #grid = new InkGrid()
  near(ink: readonly InkStroke[], box: Box): InkStroke[] {
    this.#follow(ink)
    return this.#grid.near(box)
  }
  #follow(ink: readonly InkStroke[]) {
    if (ink === this.#ink) return
    const { gone, added } = changed(this.#ink, ink)
    this.#ink = ink
    if (gone.length + added.length > ink.length) {
      this.#grid = new InkGrid()
      for (const stroke of ink) this.#grid.add(stroke)
      return
    }
    for (const stroke of gone) this.#grid.remove(stroke)
    for (const stroke of added) this.#grid.add(stroke)
  }
}
