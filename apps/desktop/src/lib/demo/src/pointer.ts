import { type Shape, SHAPES, shapeOf } from './bibata'

export interface Point {
  x: number
  y: number
}
const PEN = 'M4 28 L7 19 L22 4 L28 10 L13 25 Z M7 19 L13 25'
export function boxOf(selector: string): Point | null {
  const boxes = [...document.querySelectorAll(selector)].map((one) => one.getBoundingClientRect())
  const box = boxes.find(({ width, height }) => width || height)
  return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null
}
export function onPlane(host: string, camera: { x: number; y: number; scale: number }, point: Point): Point | null {
  const box = document.querySelector(host)?.getBoundingClientRect()
  if (!box) return null
  return {
    x: box.left + box.width / 2 + (point.x - camera.x) * camera.scale,
    y: box.top + box.height / 2 + (point.y - camera.y) * camera.scale,
  }
}
const SIZE = 48
const SVG = 'http://www.w3.org/2000/svg'
const LIGHT = '#ffffff'
const DARK = '#000000'
const INK = '#111318'
const placed = (left: number, top: number, look: string) =>
  `position:absolute;left:${SIZE + left}px;top:${SIZE + top}px;${look}`
function round(size: number, look: string): HTMLElement {
  const div = document.createElement('div')
  div.style.cssText = placed(-size / 2, -size / 2, `width:${size}px;height:${size}px;border-radius:50%;${look}`)
  return div
}
function drawing(size: number, view: number, look: string, paths: readonly { d: string; look: string }[]) {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', `0 0 ${view} ${view}`)
  svg.style.cssText = `${look};width:${size}px;height:${size}px;overflow:visible`
  for (const one of paths) {
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', one.d)
    path.style.cssText = one.look
    svg.append(path)
  }
  return svg
}
const penDrawn = () =>
  drawing(44, 32, placed(-5.5, -38.5, 'filter:drop-shadow(0 2px 3px rgb(0 0 0 / 0.35))'), [
    { d: PEN, look: `fill:${LIGHT};stroke:${INK};stroke-width:2;stroke-linejoin:round` },
  ])
function shapeDrawn(name: Shape) {
  const { hot, parts } = SHAPES[name]
  const [left, top] = hot.map((one) => (-one * SIZE) / 256)
  return drawing(
    SIZE,
    256,
    placed(left ?? 0, top ?? 0, 'filter:drop-shadow(0 2px 3px rgb(0 0 0 / 0.3))'),
    parts.map(({ d, fill, outlined }) => ({
      d,
      look: `fill:var(--${fill});${outlined ? 'stroke:var(--edge);stroke-width:17' : ''}`,
    })),
  )
}
export class Pointer {
  private readonly root = document.createElement('div')
  private readonly ring = round(60, 'border:3px solid #7c6bf5;opacity:0')
  private readonly shapes = new Map<Shape, SVGSVGElement>()
  private shown = ''
  private last: Point | null = null
  constructor(look: 'mouse' | 'touch' | 'pen') {
    const { root } = this
    root.setAttribute('aria-hidden', 'true')
    root.style.cssText = `position:fixed;left:${-SIZE}px;top:${-SIZE}px;width:${SIZE * 2}px;height:${SIZE * 2}px;z-index:2147483647;pointer-events:none;will-change:transform;display:none`
    root.append(this.ring)
    if (look === 'touch')
      root.append(
        round(34, `background:rgb(255 255 255 / 0.7);border:3px solid ${INK};box-shadow:0 2px 8px rgb(0 0 0 / 0.35)`),
      )
    else if (look === 'pen') root.append(penDrawn())
    else for (const name of ['arrow', 'hand', 'text'] as const) this.shapes.set(name, shapeDrawn(name))
    root.append(...this.shapes.values())
    root.dataset.covers = ''
    document.body.append(root)
  }
  private dress(at: Point): void {
    const [body, edge] = document.documentElement.dataset.theme === 'light' ? [DARK, LIGHT] : [LIGHT, DARK]
    this.root.style.setProperty('--body', body)
    this.root.style.setProperty('--edge', edge)
    const under = document.elementFromPoint(at.x, at.y)
    const shape = shapeOf(under ? getComputedStyle(under).cursor : 'auto', under)
    for (const [name, svg] of this.shapes) svg.style.display = name === shape ? 'block' : 'none'
  }
  where(): Point | null {
    return this.last
  }
  show(at: Point | null, press = 0): void {
    this.last = at
    const key = at ? `${at.x.toFixed(1)},${at.y.toFixed(1)},${press.toFixed(2)}` : ''
    if (key === this.shown) return
    this.shown = key
    this.root.style.display = at ? 'block' : 'none'
    if (!at) return
    if (this.shapes.size) this.dress(at)
    this.root.style.transform = `translate(${at.x}px, ${at.y}px) scale(${1 - 0.12 * press})`
    this.ring.style.opacity = String(press)
    this.ring.style.transform = `scale(${1.6 - 0.6 * press})`
  }
}
