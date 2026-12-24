import type { InkStroke } from '@orden/markdown/canvas'
import { bounds, grown, type Point, rubbedStroke } from '../../plane/src/api'
import type { InkIndex } from './ink-grid'

export class Rubbing {
  readonly #index: InkIndex
  readonly #now = new Map<InkStroke, InkStroke[]>()
  #seen: { from: InkStroke[]; to: InkStroke[] } | null = null
  constructor(index: InkIndex) {
    this.#index = index
  }
  get touched(): boolean {
    return this.#now.size > 0
  }
  rub(ink: readonly InkStroke[], ats: readonly Point[], reach: number, whole: boolean): boolean {
    const way = bounds(ats.map((at) => ({ ...at, width: 0, height: 0 })))
    if (!way) return false
    let changed = false
    for (const stroke of this.#index.near(ink, grown(way, reach + 1))) {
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
  over(ink: InkStroke[]): InkStroke[] {
    if (!this.#now.size) return ink
    if (this.#seen?.from === ink) return this.#seen.to
    const to = ink.flatMap((stroke) => this.#now.get(stroke) ?? [stroke])
    this.#seen = { from: ink, to }
    return to
  }
}
