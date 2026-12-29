import { hunksOf } from '@orden/markdown/canvas-diff'
import { type Box, overlaps } from './geometry'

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
export class BoxIndex<T> {
  #all: readonly T[] = []
  readonly #cells = new Map<number, Set<T>>()
  readonly #wide = new Set<T>()
  readonly #waiting = new Set<T>()
  constructor(private readonly boxOf: (one: T) => Box) {}
  follow(all: readonly T[]): { gone: T[]; added: T[] } {
    const hunks = hunksOf(this.#all, all)
    this.#all = all
    const was = new Set(hunks.flatMap((hunk) => hunk.was))
    const is = new Set(hunks.flatMap((hunk) => hunk.is))
    const gone = [...was].filter((one) => !is.has(one))
    const added = [...is].filter((one) => !was.has(one))
    for (const one of gone) if (!this.#waiting.delete(one)) this.#hold(one, false)
    for (const one of added) this.#waiting.add(one)
    return { gone, added }
  }
  get waiting(): number {
    return this.#waiting.size
  }
  file(most: number): number {
    let filed = 0
    for (const one of this.#waiting) {
      if (filed >= most) break
      this.#waiting.delete(one)
      this.#hold(one, true)
      filed++
    }
    return filed
  }
  #hold(one: T, held: boolean) {
    const under = cellsUnder(this.boxOf(one), CELL)
    if (under.count > MOST_CELLS) {
      if (held) this.#wide.add(one)
      else this.#wide.delete(one)
      return
    }
    under.each((across, down) => {
      const key = keyOf(across, down)
      const cell = this.#cells.get(key) ?? new Set()
      if (held) this.#cells.set(key, cell.add(one))
      else if (cell.delete(one) && !cell.size) this.#cells.delete(key)
    })
  }
  near(all: readonly T[], box: Box, meets: (box: Box, one: Box) => boolean = overlaps): T[] {
    this.follow(all)
    this.file(Infinity)
    const found = new Set(this.#wide)
    const gather = (cell?: ReadonlySet<T>) => cell?.forEach((one) => found.add(one))
    const under = cellsUnder(box, CELL)
    if (under.count > this.#cells.size) for (const cell of this.#cells.values()) gather(cell)
    else under.each((across, down) => gather(this.#cells.get(keyOf(across, down))))
    return [...found].filter((one) => meets(box, this.boxOf(one)))
  }
}
