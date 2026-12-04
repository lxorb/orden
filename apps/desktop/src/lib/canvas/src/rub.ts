import type { InkStroke } from '@orden/markdown/canvas'
import { bounds, type Point, rubbedStroke } from '../../plane/src/api'
import type { InkIndex } from './ink-grid'

export class Rubbing {
  readonly #index: InkIndex
  readonly #now = new Map<InkStroke, InkStroke[]>()
  #seen: { from: readonly InkStroke[]; to: readonly InkStroke[] } | null = null
  constructor(index: InkIndex) {
    this.#index = index
  }
  get touched(): boolean {
    return this.#now.size > 0
  }
  rub(ink: readonly InkStroke[], ats: readonly Point[], reach: number, whole: boolean): boolean {
    const way = bounds(ats.map((at) => ({ ...at, width: 0, height: 0 })))
    if (!way) return false
    const room = reach + 1
    const near = { x: way.x - room, y: way.y - room, width: way.width + 2 * room, height: way.height + 2 * room }
    let changed = false
    for (const stroke of this.#index.near(ink, near)) {
      const pieces = this.#now.get(stroke) ?? [stroke]
      if (!pieces.length) continue
      const left = pieces.flatMap((piece) => rubbedStroke(piece, ats, reach, whole, way))
      if (left.length === pieces.length && left.every((piece, at) => piece === pieces[at])) continue
      this.#now.set(stroke, left)
      changed = true
    }
    if (changed) this.#seen = null
    return changed
  }
  over(ink: readonly InkStroke[]): readonly InkStroke[] {
    if (!this.#now.size) return ink
    if (this.#seen?.from === ink) return this.#seen.to
    const to: InkStroke[] = []
    for (const stroke of ink) {
      const pieces = this.#now.get(stroke)
      if (pieces) to.push(...pieces)
      else to.push(stroke)
    }
    this.#seen = { from: ink, to }
    return to
  }
}
