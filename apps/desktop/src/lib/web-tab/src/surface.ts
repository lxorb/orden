import { placeBefore } from '../../platform/src/api'
import { hear, overlays } from '../../ui-kit/src/api'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
export interface Standing {
  surface: string | null
  hole: HTMLElement | null
  onScreen: boolean
  covered: boolean
  lent: boolean
  posing: boolean
}
const UNSEEN: Rect = { x: 0, y: 0, width: 1280, height: 800 }
const HIDDEN = 'visibility: hidden'
const SHELF = `position: fixed; left: 0; top: 0; ${HIDDEN}`
const SEEN = 'visibility: visible'
const DRAWN_UNSEEN = `${SEEN}; position: absolute; left: 0; top: 0; transform: scale(0.0001); transform-origin: 0 0; pointer-events: none`
const up = new WeakMap<Standing, HTMLEmbedElement>()
const watching =
  typeof ResizeObserver === 'function'
    ? new ResizeObserver((all) => {
        for (const { target, contentRect } of all) sized(target as HTMLEmbedElement, contentRect)
      })
    : null
let shelf: HTMLElement | null = null
function onShelf(): HTMLElement {
  if (shelf?.isConnected) return shelf
  shelf = document.createElement('div')
  shelf.style.cssText = SHELF
  shelf.ariaHidden = 'true'
  document.body.append(shelf)
  return shelf
}
function sized(element: HTMLEmbedElement, { width, height }: Pick<Rect, 'width' | 'height'>): void {
  if (width <= 0 || height <= 0) return
  element.width = String(width)
  element.height = String(height)
}
export function surface(id: string): HTMLEmbedElement {
  const element = document.createElement('embed')
  element.type = 'application/x-chromium-surface-embed'
  element.tabIndex = -1
  Object.assign(element.dataset, { contentId: id, allowPinchZoom: '' })
  return element
}
function pressEnded(): void {
  const holder = document.activeElement
  if (!(holder instanceof HTMLEmbedElement) || overlays.depth > 0) return
  holder.blur()
  holder.focus({ preventScroll: true })
}
function ended(page: Standing, element: HTMLEmbedElement): void {
  up.delete(page)
  watching?.unobserve(element)
  element.remove()
}
function begun(page: Standing, id: string): HTMLEmbedElement {
  const element = surface(id)
  sized(element, roomOf(page))
  up.set(page, element)
  hear(window, { mouseup: pressEnded }, true)
  watching?.observe(element)
  return element
}
export function stand(page: Standing): void {
  const before = up.get(page)
  if (before && before.dataset.contentId !== page.surface) ended(page, before)
  if (page.surface === null) return
  const element = up.get(page) ?? begun(page, page.surface)
  const at = page.hole ?? onShelf()
  if (page.lent && !page.hole) sized(element, UNSEEN)
  element.style.cssText = page.onScreen && !page.covered ? SEEN : page.lent || page.posing ? DRAWN_UNSEEN : HIDDEN
  if (!page.onScreen) element.blur()
  if (element.parentElement !== at) placeBefore(at, element, null)
}
export function roomOf({ hole }: Standing): Rect {
  const room = hole?.getBoundingClientRect()
  return room && room.width > 0 && room.height > 0 ? room : UNSEEN
}
export function boxOf(page: Standing): Rect | null {
  return page.onScreen ? (page.hole?.getBoundingClientRect() ?? null) : null
}
export function focusOn(page: Standing): void {
  up.get(page)?.focus({ preventScroll: true })
}
