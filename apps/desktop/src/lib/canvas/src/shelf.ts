import { paintable } from '../../plane/src/api'
import { BLEED, type Shelf, SIDE, type Surface, TILE } from './tiles'

const fresh = (): HTMLCanvasElement | null => {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = SIDE
  canvas.height = SIDE
  return canvas
}
interface Drawn extends Surface {
  image: HTMLCanvasElement
}
export class TileShelf implements Shelf {
  readonly element: HTMLElement
  readonly #ratio: number
  readonly #onremove: () => void
  constructor(
    into: HTMLElement,
    ratio: number,
    readonly scale: number,
    onremove: () => void = () => undefined,
  ) {
    this.#ratio = ratio
    this.#onremove = onremove
    this.element = document.createElement('div')
    this.element.className = 'level'
    this.element.style.setProperty('--tile-in', `${BLEED / ratio}px`)
    this.element.style.setProperty('--tile-out', `${(BLEED + TILE) / ratio}px`)
    into.append(this.element)
  }
  make(): Drawn | null {
    const image = fresh()
    const context = image && paintable(image)
    return image && context ? { image, context } : null
  }
  put(surface: Surface, across: number, down: number) {
    const { image } = surface as Drawn
    const side = `${SIDE / this.#ratio}px`
    Object.assign(image.style, {
      left: `${(across * TILE - BLEED) / this.#ratio}px`,
      top: `${(down * TILE - BLEED) / this.#ratio}px`,
      width: side,
      height: side,
    })
    this.element.append(image)
  }
  drop(surface: Surface) {
    ;(surface as Drawn).image.remove()
  }
  show(on: boolean) {
    this.element.style.visibility = on ? '' : 'hidden'
  }
  move(x: number, y: number, k: number) {
    const exact = Math.abs(k - 1) < 1e-6
    const at = (one: number) => (exact ? Math.round(one * this.#ratio) / this.#ratio : one)
    this.element.classList.toggle('exact', exact)
    this.element.style.transform = exact
      ? `translate(${at(x)}px, ${at(y)}px)`
      : `translate(${at(x)}px, ${at(y)}px) scale(${k})`
  }
  remove() {
    this.element.remove()
    this.#onremove()
  }
}
