import { on } from 'svelte/events'
import { Heights } from './heights'

const LEAST_ROW = 28
const LEAST_TOUCH = 56
const SPARE = 6
const UNMEASURED = 800
export function scrollerOf(from: HTMLElement): HTMLElement | null {
  for (let box = from.parentElement; box; box = box.parentElement) {
    const flow = getComputedStyle(box).overflowY
    if (flow === 'auto' || flow === 'scroll') return box
  }
  return null
}
export function tokenFloor(touch: boolean): number {
  return touch ? LEAST_TOUCH : LEAST_ROW
}
export function tokenRow(touch: boolean): number {
  const said = getComputedStyle(document.documentElement).getPropertyValue('--row-height')
  const px = Number.parseFloat(said)
  return Number.isFinite(px) && px > 0 ? px : touch ? LEAST_TOUCH : LEAST_ROW
}
export function measuredRow(list: HTMLElement): number {
  return list.querySelector(':scope > [data-row]:not([data-away])')?.getBoundingClientRect().height ?? 0
}
export interface Place<T = unknown> {
  item: T
  at: number
  key: string
  top: number
  away: boolean
  row: { 'data-row': number; 'data-away': '' | undefined; style: string | undefined }
}
interface Long<T> {
  items: () => readonly T[]
  key: (item: T, at: number) => string
  height: (row: number) => number | ((line: number) => number)
  row?: (list: HTMLElement) => number
  across?: () => number
  stays?: () => readonly (number | undefined)[]
}
export class LongList<T> {
  top = $state(0)
  room = $state(0)
  box: HTMLElement | null = null
  #list: HTMLElement | null = null
  #row = $state(0)
  #standing = $state<string | null>(null)
  constructor(private readonly long: Long<T>) {}
  readonly #items = $derived.by(() => this.long.items())
  readonly #across = $derived.by(() => this.long.across?.() ?? 1)
  readonly #height = $derived.by(() => {
    const height = this.long.height(this.#row)
    return typeof height === 'number' ? () => height : height
  })
  readonly heights = $derived(new Heights(Math.ceil(this.#items.length / this.#across), this.#height))
  readonly #span = $derived.by(() => {
    const { count, total } = this.heights
    const room = this.room || UNMEASURED
    return this.heights.span(this.top, room, count && Math.min((SPARE * total) / count, room / 2))
  })
  readonly #stands = $derived.by(() =>
    this.#standing === null ? -1 : this.#items.findIndex((item, at) => this.long.key(item, at) === this.#standing),
  )
  readonly drawn = $derived.by((): Place<T>[] => {
    const { first, last } = this.#span
    const near = Array.from({ length: (last - first + 1) * this.#across }, (_, one) => first * this.#across + one)
    const isAway = (at: number) => {
      const line = this.#lineOf(at)
      return line < first || line > last || this.heights.heightOf(line) === 0
    }
    const stays = [this.#stands, ...(this.long.stays?.() ?? [])].filter((at) => at !== undefined)
    return [...near.filter((at) => !isAway(at)), ...stays]
      .sort((one, other) => one - other)
      .flatMap((at, index, all) => {
        const item = this.#items[at]
        if (item === undefined || at === all[index - 1]) return []
        const top = this.heights.top(this.#lineOf(at))
        const away = isAway(at)
        const style = away ? `position: absolute; inset-inline: 0; top: ${String(top)}px` : undefined
        const row = { 'data-row': at, 'data-away': away ? ('' as const) : undefined, style }
        return [{ item, at, key: this.long.key(item, at), top, away, row }]
      })
  })
  readonly #some = $derived(this.drawn.length > 0)
  get above(): number {
    return this.#span.above
  }
  get below(): number {
    return this.#span.below
  }
  tall(line = 0): number {
    return this.#height(line)
  }
  #lineOf(at: number): number {
    return Math.floor(at / this.#across)
  }
  readonly refresh = (): void => {
    if (!this.#list) return
    const row = (this.long.row ?? measuredRow)(this.#list)
    if (row > 0) this.#row = row
    this.#measure()
  }
  readonly #measure = (): void => {
    if (!this.#list || !this.box) return
    this.top = this.box.getBoundingClientRect().top - this.#list.getBoundingClientRect().top
    this.room = this.box.clientHeight
  }
  readonly follow = (list: HTMLElement): (() => void) | undefined => {
    const box = scrollerOf(list)
    if (!box) return undefined
    this.box = box
    this.#list = list
    const watch = new ResizeObserver(this.refresh)
    watch.observe(box)
    watch.observe(list, { box: 'border-box' })
    const heard = [
      on(box, 'scroll', this.#measure, { passive: true }),
      on(list, 'focusin', ({ target }) => this.#stand(target)),
      on(list, 'focusout', ({ target, relatedTarget }) => {
        if (target !== document.activeElement) this.#stand(relatedTarget)
      }),
    ]
    $effect(() => {
      if (this.#some) this.refresh()
    })
    return () => {
      watch.disconnect()
      for (const unheard of heard) unheard()
      this.#list = null
      this.box = null
    }
  }
  #stand(on: EventTarget | null): void {
    const row = on instanceof HTMLElement ? on.closest<HTMLElement>('[data-row]') : null
    const at = row?.parentElement === this.#list ? Number(row.dataset.row) : -1
    const item = this.#items[at]
    this.#standing = item === undefined ? null : this.long.key(item, at)
  }
  #placeOf(at: number): { top: number; end: number } {
    const line = this.#lineOf(at)
    return { top: this.heights.top(line), end: this.heights.top(line + 1) }
  }
  sees(at: number): boolean {
    const { top, end } = this.#placeOf(at)
    return this.room > 0 && top >= this.top && end <= this.top + this.room
  }
  reach(at: number): void {
    const { box } = this
    if (!box || !(at in this.#items)) return
    this.refresh()
    const { top, end } = this.#placeOf(at)
    if (top < this.top) box.scrollTop += top - this.top
    else if (end > this.top + this.room) box.scrollTop += end - this.top - this.room
    this.#measure()
  }
}
