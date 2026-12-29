import { quietly } from '../../platform/src/api'

export const marked = (name: string, value: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-${name}="${value.replace(/["\\]/g, '\\$&')}"]`)
export function shownBox(paneId: string): DOMRect | null {
  const pane = marked('pane', paneId)
  if (!pane) return null
  const box = pane.getBoundingClientRect()
  const top = pane.querySelector(':scope > .head')?.getBoundingClientRect().bottom ?? box.top
  return new DOMRect(box.left, top, box.width, box.bottom - top)
}
function shownCopy(one: Element, pairs: [Element, Element][]): Element {
  const twin = one.cloneNode(false) as Element
  pairs.push([one, twin])
  for (const child of one.childNodes) {
    if (!(child instanceof Element)) twin.append(child.cloneNode(true))
    else if (!(child instanceof HTMLElement && child.hidden)) twin.append(shownCopy(child, pairs))
  }
  return twin
}
type Offsets = (one: Element) => readonly [number, number]
const exactly: Offsets = (one) => [one.scrollTop, one.scrollLeft]
const scrolled = new WeakMap<Element, readonly [number, number]>()
const lastScrolled: Offsets = (one) => scrolled.get(one) ?? [0, 0]
if (typeof addEventListener === 'function') {
  addEventListener(
    'scroll',
    ({ target }) => {
      if (target instanceof Element) scrolled.set(target, exactly(target))
    },
    { capture: true, passive: true },
  )
}
function painted(paint: () => unknown): boolean {
  try {
    paint()
    return true
  } catch (error: unknown) {
    quietly(error)
    return false
  }
}
function stillOf(one: HTMLCanvasElement | HTMLVideoElement): HTMLCanvasElement {
  const still = document.createElement('canvas')
  const video = one instanceof HTMLVideoElement
  still.width = video ? one.videoWidth : one.width
  still.height = video ? one.videoHeight : one.height
  still.className = one.className
  still.style.cssText = one.style.cssText
  painted(() => still.getContext('2d')?.drawImage(one, 0, 0))
  return still
}
function copyOf(pane: HTMLElement, offsets: Offsets) {
  const pairs: [Element, Element][] = []
  const copy = shownCopy(pane, pairs) as HTMLElement
  const scrolls: [Element, readonly [number, number]][] = []
  for (const [one, twin] of pairs.slice(1)) {
    const at = offsets(one)
    if (at[0] || at[1]) scrolls.push([twin, at])
    if (one instanceof HTMLCanvasElement || (one instanceof HTMLVideoElement && one.videoWidth && one.videoHeight))
      twin.replaceWith(stillOf(one))
  }
  copy.querySelector(':scope > .head')?.remove()
  copy.removeAttribute('data-pane')
  copy.setAttribute('inert', '')
  copy.removeAttribute('style')
  for (const one of copy.querySelectorAll('iframe, video, audio, object, embed, .cm-cursorLayer')) one.remove()
  for (const name of ['id', 'tabindex', 'contenteditable'])
    for (const one of copy.querySelectorAll(`[${name}]`)) one.removeAttribute(name)
  return { copy, scrolls }
}
const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'line-height']
interface InStrip {
  box: DOMRect
  copy: HTMLElement
}
function inStrip(id: string, inherited: Map<Element, string>): InStrip | null {
  const tab = marked('box', id)
  const lane = tab?.parentElement
  const strip = tab?.closest<HTMLElement>('[data-strip]')
  const around = strip?.parentElement
  if (!tab || !lane || !strip || !around) return null
  const [box, whole] = [tab.getBoundingClientRect(), strip.getBoundingClientRect()]
  if (box.width <= 0 || box.left < whole.left - 1 || box.right > whole.right + 1) return null
  if (!inherited.has(strip)) {
    const style = getComputedStyle(around)
    const names = [...[...style].filter((name) => name.startsWith('--')), ...INHERITED]
    inherited.set(strip, names.map((name) => `${name}:${style.getPropertyValue(name)};`).join(''))
  }
  const copy = strip.cloneNode(false) as HTMLElement
  const track = lane.cloneNode(false) as HTMLElement
  const inner = tab.cloneNode(true) as HTMLElement
  inner.removeAttribute('data-box')
  inner.classList.remove('away')
  for (const one of inner.querySelectorAll('[id]')) one.removeAttribute('id')
  track.style.translate = `${-strip.scrollLeft}px 0`
  track.append(inner)
  copy.append(track)
  for (const name of ['data-strip', 'data-region', 'data-tauri-drag-region']) copy.removeAttribute(name)
  copy.setAttribute('inert', '')
  copy.style.cssText = `${inherited.get(strip) ?? ''}${copy.style.cssText}`
  Object.assign(copy.style, {
    position: 'absolute',
    left: `${whole.x - box.x}px`,
    top: `${whole.y - box.y}px`,
    width: `${whole.width}px`,
    height: `${whole.height}px`,
    overflow: 'clip',
    transition: 'none',
  })
  return { box, copy }
}
export function tabsInStrips(tabs: readonly { id: string }[]): ReadonlyMap<string, InStrip | null> {
  const inherited = new Map<Element, string>()
  return new Map(tabs.map(({ id }) => [id, inStrip(id, inherited)]))
}
interface Snapshot {
  html: string
  w: number
  h: number
}
const seen = (box: DOMRect | null): box is DOMRect => !!box && box.width > 0 && box.height > 0
export function snapshotOf(paneId: string, read?: DOMRect): (() => Snapshot | null) | null {
  const pane = marked('pane', paneId)
  if (!pane) return null
  if (read) return seen(read) ? snapshotFrom(pane, read) : null
  const taken = copyOf(pane, lastScrolled)
  return () => {
    const box = shownBox(paneId)
    return seen(box) ? pictured(taken, box) : null
  }
}
export function snapshotFrom(pane: HTMLElement, box: DOMRect): () => Snapshot {
  const taken = copyOf(pane, exactly)
  return () => pictured(taken, box)
}
function pictured({ copy, scrolls }: ReturnType<typeof copyOf>, box: DOMRect): Snapshot {
  copy.style.width = `${box.width}px`
  copy.style.height = `${box.height}px`
  for (const [twin, at] of scrolls) twin.setAttribute(SCROLLED, at.join(' '))
  for (const canvas of copy.querySelectorAll('canvas')) {
    const picture = document.createElement('img')
    if (!painted(() => (picture.src = pictureOf(canvas)))) continue
    picture.className = canvas.className
    picture.style.cssText = canvas.style.cssText
    picture.setAttribute('width', String(canvas.width))
    picture.setAttribute('height', String(canvas.height))
    canvas.replaceWith(picture)
  }
  return { html: copy.outerHTML, w: box.width, h: box.height }
}
const SCROLLED = 'data-overview-scrolled'
const PICTURE = 512
function pictureOf(canvas: HTMLCanvasElement): string {
  const by = PICTURE / Math.max(canvas.width, canvas.height, 1)
  if (by >= 1) return canvas.toDataURL('image/webp', 0.7)
  const small = document.createElement('canvas')
  small.width = Math.max(1, Math.round(canvas.width * by))
  small.height = Math.max(1, Math.round(canvas.height * by))
  small.getContext('2d')?.drawImage(canvas, 0, 0, small.width, small.height)
  return small.toDataURL('image/webp', 0.7)
}
export function scrolledBack(root: Element) {
  const places = [...root.querySelectorAll(`[${SCROLLED}]`)].map((one) => {
    const [top = 0, left = 0] = (one.getAttribute(SCROLLED) ?? '').split(' ').map(Number)
    return { one, top, left }
  })
  for (const { one, top, left } of places) {
    one.scrollTop = top
    one.scrollLeft = left
  }
}
