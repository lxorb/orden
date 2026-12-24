import type { InkStroke } from '@orden/markdown/canvas'
import { type Box, overlaps, strokeBox } from '../../plane/src/api'
import { hunksOf } from '@orden/markdown/canvas-diff'

const HALF = 2 ** 20
export const keyOf = (across: number, down: number): number => (across + HALF) * 2 * HALF + (down + HALF)
export function cellsUnder({ x, y, width, height }: Box, side: number) {
  const cell = (value: number) => Math.max(-HALF, Math.min(HALF - 1, Math.floor(value / side)))
  const [left, top, right, bottom] = [cell(x), cell(y), cell(x + width), cell(y + height)]
  return {
    count: (right - left + 1) * (bottom - top + 1),
    each(visit: (across: number, down: number) => void) {
      for (let across = left; across <= right; across++) {
        for (let down = top; down <= bottom; down++) visit(across, down)
      }
    },
  }
}
const CELL = 256
const MOST_CELLS = 1024
export class InkIndex {
  #ink: readonly InkStroke[] = []
  readonly #cells = new Map<number, Set<InkStroke>>()
  readonly #wide = new Set<InkStroke>()
  readonly #waiting = new Set<InkStroke>()
  follow(ink: readonly InkStroke[]): { gone: InkStroke[]; added: InkStroke[] } {
    const hunks = hunksOf(this.#ink, ink)
    this.#ink = ink
    const was = new Set(hunks.flatMap((hunk) => hunk.was))
    const is = new Set(hunks.flatMap((hunk) => hunk.is))
    const gone = [...was].filter((stroke) => !is.has(stroke))
    const added = [...is].filter((stroke) => !was.has(stroke))
    for (const stroke of gone) if (!this.#waiting.delete(stroke)) this.#hold(stroke, false)
    for (const stroke of added) this.#waiting.add(stroke)
    return { gone, added }
  }
  get waiting(): number {
    return this.#waiting.size
  }
  file(most: number): number {
    let filed = 0
    for (const stroke of this.#waiting) {
      if (filed >= most) break
      this.#waiting.delete(stroke)
      this.#hold(stroke, true)
      filed++
    }
    return filed
  }
  #hold(stroke: InkStroke, held: boolean) {
    const under = cellsUnder(strokeBox(stroke), CELL)
    if (under.count > MOST_CELLS) {
      if (held) this.#wide.add(stroke)
      else this.#wide.delete(stroke)
      return
    }
    under.each((across, down) => {
      const key = keyOf(across, down)
      const cell = this.#cells.get(key) ?? new Set()
      if (held) this.#cells.set(key, cell.add(stroke))
      else if (cell.delete(stroke) && !cell.size) this.#cells.delete(key)
    })
  }
  near(ink: readonly InkStroke[], box: Box): InkStroke[] {
    this.follow(ink)
    this.file(Infinity)
    const found = new Set(this.#wide)
    const gather = (cell?: ReadonlySet<InkStroke>) => cell?.forEach((stroke) => found.add(stroke))
    const under = cellsUnder(box, CELL)
    if (under.count > MOST_CELLS) for (const cell of this.#cells.values()) gather(cell)
    else under.each((across, down) => gather(this.#cells.get(keyOf(across, down))))
    return [...found].filter((stroke) => overlaps(strokeBox(stroke), box))
  }
}
