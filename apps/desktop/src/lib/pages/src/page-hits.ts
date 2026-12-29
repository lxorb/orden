import { countIn } from '@orden/scan/search/find'
import type { Box } from '../../plane/src/api'

export function sideBySide(boxes: readonly Box[]): Box[] {
  const out: Box[] = []
  for (const { x, y, width, height } of boxes) {
    const last = out.at(-1)
    const same = last && Math.abs(last.y - y) < 1 && Math.abs(last.height - height) < 1
    if (same && Math.abs(last.x + last.width - x) < 1) last.width = x + width - last.x
    else out.push({ x, y, width, height })
  }
  return out
}
export class PageText {
  #term = ''
  #count = 0
  constructor(private readonly folded: string) {}
  count(term: string): number {
    if (term !== this.#term) {
      this.#term = term
      this.#count = countIn(this.folded, term)
    }
    return this.#count
  }
}
export interface PageHit {
  page: string
  nth: number
}
export interface PageCount {
  page: string
  count: number
}
export class PageHits {
  readonly length: number
  constructor(
    private readonly pages: readonly PageCount[],
    private readonly cards: readonly string[],
  ) {
    this.length = this.before(pages.length) + cards.length
  }
  before(page: number): number {
    let sum = 0
    for (const { count } of this.pages.slice(0, page)) sum += count
    return sum
  }
  at(index: number): PageHit | string | undefined {
    let nth = index
    for (const { page, count } of this.pages) {
      if (nth < count) return { page, nth }
      nth -= count
    }
    return this.cards[nth]
  }
  indexOf(hit: PageHit | string): number {
    if (typeof hit === 'string') {
      const card = this.cards.indexOf(hit)
      return card < 0 ? -1 : this.before(this.pages.length) + card
    }
    const page = this.pages.findIndex((one) => one.page === hit.page)
    return hit.nth < (this.pages[page]?.count ?? 0) ? this.before(page) + hit.nth : -1
  }
}
