export function marked(name: string, value: string): HTMLElement | null {
  const quoted = value.replace(/["\\]/g, '\\$&')
  return document.querySelector<HTMLElement>(`[data-${name}="${quoted}"]`)
}
const paneBody = (paneId: string): HTMLElement | null => marked('pane', paneId)
export function shownBox(paneId: string): DOMRect | null {
  const pane = paneBody(paneId)
  if (!pane) return null
  const box = pane.getBoundingClientRect()
  const head = pane.querySelector(':scope > .head')?.getBoundingClientRect()
  const top = head ? head.bottom : box.top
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
    (event) => {
      const one = event.target
      if (one instanceof Element) scrolled.set(one, [one.scrollTop, one.scrollLeft])
    },
    { capture: true, passive: true },
  )
}
function copyOf(pane: HTMLElement, offsets: Offsets) {
  const pairs: [Element, Element][] = []
  const copy = shownCopy(pane, pairs) as HTMLElement
  const canvases: [HTMLCanvasElement, HTMLCanvasElement][] = []
  const frames: [HTMLVideoElement, Element][] = []
  const scrolls: [Element, number, number][] = []
  pairs.slice(1).forEach(([one, twin]) => {
    if (one instanceof HTMLCanvasElement && twin instanceof HTMLCanvasElement) canvases.push([one, twin])
    if (one instanceof HTMLVideoElement) frames.push([one, twin])
    const [top, left] = offsets(one)
    if (top || left) scrolls.push([twin, top, left])
  })
  copy.querySelector(':scope > .head')?.remove()
  copy.removeAttribute('data-pane')
  copy.setAttribute('inert', '')
  copy.removeAttribute('style')
  for (const [video, twin] of frames) {
    const still = frameOf(video)
    if (still) twin.replaceWith(still)
  }
  for (const one of copy.querySelectorAll('iframe, video, audio, object, embed, .cm-cursorLayer')) one.remove()
  for (const one of copy.querySelectorAll('[id]')) one.removeAttribute('id')
  for (const one of copy.querySelectorAll('[tabindex], [contenteditable]')) {
    one.removeAttribute('tabindex')
    one.removeAttribute('contenteditable')
  }
  for (const [canvas, twin] of canvases) drawnOnto(canvas, twin)
  return { copy, scrolls }
}
export function paneLookOf(pane: HTMLElement): HTMLElement {
  const copy = pane.cloneNode(true) as HTMLElement
  copy.removeAttribute('data-pane')
  copy.setAttribute('inert', '')
  for (const one of copy.querySelectorAll('iframe, video, audio, object, embed')) one.remove()
  for (const one of copy.querySelectorAll('[id], [data-box], [data-pane]')) {
    one.removeAttribute('id')
    one.removeAttribute('data-box')
    one.removeAttribute('data-pane')
  }
  return copy
}
export function tabCopyOf(id: string, inherited: Map<Element, string>): HTMLElement | null {
  const tab = marked('box', id)
  const box = tab?.getBoundingClientRect()
  if (!tab || !box || box.width <= 0) return null
  const parent = tab.parentElement
  let given = parent ? inherited.get(parent) : ''
  if (parent && given === undefined) {
    const style = getComputedStyle(parent)
    given = ''
    for (const name of style) {
      if (name.startsWith('--')) given += `${name}:${style.getPropertyValue(name)};`
    }
    for (const name of ['color', 'font-family', 'font-size', 'font-weight', 'line-height'])
      given += `${name}:${style.getPropertyValue(name)};`
    inherited.set(parent, given)
  }
  const copy = tab.cloneNode(true) as HTMLElement
  copy.removeAttribute('data-box')
  copy.classList.remove('away')
  copy.setAttribute('inert', '')
  for (const one of copy.querySelectorAll('[id]')) one.removeAttribute('id')
  copy.style.cssText = `${given ?? ''}${copy.style.cssText}`
  copy.style.position = 'absolute'
  copy.style.left = '0'
  copy.style.top = '0'
  copy.style.transform = 'none'
  copy.style.width = `${box.width}px`
  copy.style.height = `${box.height}px`
  return copy
}
interface Snapshot {
  html: string
  w: number
  h: number
}
const seen = (box: DOMRect | null): box is DOMRect => !!box && box.width > 0 && box.height > 0
export function snapshotOf(paneId: string, read?: DOMRect): (() => Snapshot | null) | null {
  const pane = paneBody(paneId)
  if (!pane) return null
  if (read) return seen(read) ? snapshotFrom(pane, read) : null
  const { copy, scrolls } = copyOf(pane, lastScrolled)
  return () => {
    const box = shownBox(paneId)
    return seen(box) ? pictured(copy, scrolls, box) : null
  }
}
export function snapshotFrom(pane: HTMLElement, box: DOMRect): () => Snapshot {
  const { copy, scrolls } = copyOf(pane, exactly)
  return () => pictured(copy, scrolls, box)
}
function pictured(copy: HTMLElement, scrolls: readonly [Element, number, number][], box: DOMRect): Snapshot {
  copy.style.width = `${box.width}px`
  copy.style.height = `${box.height}px`
  for (const [twin, top, left] of scrolls) twin.setAttribute(SCROLLED, `${top} ${left}`)
  for (const canvas of copy.querySelectorAll('canvas')) {
    try {
      const picture = document.createElement('img')
      picture.src = pictureOf(canvas)
      picture.className = canvas.className
      picture.style.cssText = canvas.style.cssText
      picture.setAttribute('width', String(canvas.width))
      picture.setAttribute('height', String(canvas.height))
      canvas.replaceWith(picture)
    } catch {
      // Another origin's picture cannot be read out; it stays a blank canvas.
    }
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
  const places: [Element, number, number][] = []
  for (const one of root.querySelectorAll(`[${SCROLLED}]`)) {
    const [top, left] = (one.getAttribute(SCROLLED) ?? '').split(' ').map(Number)
    places.push([one, top ?? 0, left ?? 0])
  }
  scrolledTo(places)
}
function scrolledTo(places: readonly [Element, number, number][]) {
  for (const [twin, top, left] of places) {
    twin.scrollTop = top
    twin.scrollLeft = left
  }
}
function frameOf(video: HTMLVideoElement): HTMLCanvasElement | null {
  if (!video.videoWidth || !video.videoHeight) return null
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  canvas.className = video.className
  canvas.style.cssText = video.style.cssText
  try {
    canvas.getContext('2d')?.drawImage(video, 0, 0)
  } catch {
    return null
  }
  return canvas
}
function drawnOnto(canvas: HTMLCanvasElement, twin: HTMLCanvasElement) {
  const paint = twin.getContext('2d')
  if (!paint || !canvas.width || !canvas.height) return
  twin.width = canvas.width
  twin.height = canvas.height
  try {
    paint.drawImage(canvas, 0, 0)
  } catch {
    // A canvas holding another origin's picture cannot be read; it stays blank.
  }
}
