import { countIn } from '@orden/scan/search/find'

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
