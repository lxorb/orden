import type { Box } from '../../plane/src/api'
import {
  closeUpOf,
  densityFor,
  type Paper,
  PAPER_WAITS,
  type PaperAt,
  paperEdition,
  paperOf,
  type Part,
} from '../../pdf/src/api'
import { retrying } from '../../platform/src/api'
import { arriving, atRest } from './each-frame'
import { partStyle } from './placed'

const FIRST = 2
const CLOSE_UP = 160
const STRETCH = 1.1
export interface PaperPage {
  at: PaperAt
  number: number
}
interface Lies extends Box {
  fit: number
  sharp: number
  seen: Box | null
}
function show(image: ImageBitmap, on: HTMLCanvasElement) {
  on.width = image.width
  on.height = image.height
  on.getContext('bitmaprenderer')?.transferFromImageBitmap(image)
}
function partSeen({ x, y, width, height, fit, seen }: Lies): Part | null {
  if (!seen) return null
  const left = Math.max(0, Math.floor((seen.x - x) / fit))
  const top = Math.max(0, Math.floor((seen.y - y) / fit))
  const right = Math.min(width, Math.ceil((seen.x + seen.width - x) / fit))
  const bottom = Math.min(height, Math.ceil((seen.y + seen.height - y) / fit))
  if (right <= left || bottom <= top) return null
  return { x: left / width, y: top / height, width: (right - left) / width, height: (bottom - top) / height }
}
const same = (one: Part | null, other: Part | null) =>
  one?.x === other?.x && one?.y === other?.y && one?.width === other?.width && one?.height === other?.height
export class ShownPaper {
  paper = $state.raw<Paper | null>(null)
  lost = $state(false)
  #tries = $state(0)
  readonly #looking = retrying(() => (this.#tries += 1), { waits: PAPER_WAITS })
  #drawn = $state(0)
  #close = $state.raw<HTMLCanvasElement | null>(null)
  #closeUp = $state.raw<Part | null>(null)
  #part: Part | null = null
  readonly #lies: () => Lies | null
  readonly part = $derived.by(() => {
    const lies = this.#lies()
    const blurred = lies && this.#drawn && lies.sharp > (this.#drawn / lies.width) * STRETCH
    const part = blurred ? partSeen(lies) : null
    if (!same(part, this.#part)) this.#part = part
    return this.#part
  })
  readonly there = $derived(!!this.#closeUp)
  readonly place = $derived(partStyle(this.#closeUp ?? { x: 0, y: 0, width: 0, height: 0 }))
  constructor(asked: () => PaperPage | null, lies: () => Lies | null) {
    this.#lies = lies
    const density = $derived.by(() => {
      const sharp = lies()?.sharp
      return sharp ? densityFor(sharp) : FIRST
    })
    const across = $derived.by(() => {
      const now = lies()
      return now ? now.width * now.sharp : 0
    })
    $effect(() => {
      if (!asked()) return
      return () => {
        this.#looking.rest()
        this.paper = null
        this.#closeUp = null
      }
    })
    $effect(() => {
      const [page] = [asked(), this.#tries]
      if (!page) return
      paperEdition(page.at)
      const leaving = new AbortController()
      void paperOf(page.at, page.number, leaving.signal, false, density).then((drawn) => {
        if (leaving.signal.aborted) return
        if (drawn) this.paper = drawn
        this.lost = !this.paper
        if (this.lost) this.#looking.again()
        else this.#looking.rest()
      })
      return () => leaving.abort()
    })
    $effect(() => {
      const [page, part] = [asked(), this.part]
      if (!page || !part) {
        this.#closeUp = null
        return
      }
      const wide = across
      paperEdition(page.at)
      const leaving = new AbortController()
      const stop = atRest(CLOSE_UP, () => {
        void closeUpOf(page.at, page.number, part, wide, leaving.signal).then((image) => {
          if (image?.width && this.#close && !leaving.signal.aborted) {
            show(image, this.#close)
            this.#closeUp = part
          }
          image?.close()
        })
      })
      return () => {
        stop()
        leaving.abort()
      }
    })
  }
  readonly sheet = (on: HTMLCanvasElement) => {
    const image = this.paper?.image
    if (!image?.width) return
    return arriving(createImageBitmap(image), (own) => {
      this.#drawn = own.width
      show(own, on)
    })
  }
  readonly close = (on: HTMLCanvasElement) => {
    this.#close = on
    return () => (this.#close = null)
  }
}
