import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { pressedByPointer } from '../../press'
import { imageNotes, imageResolver } from '../../images'
import { OrdenWidget } from '../widget'
import { imageAt, type ImageSpan, type ImageSpec, imageMarkup, retag, sourceCaret, withZoom } from './markup'
import { resizeTo } from './size'
import { selectedImage, selectionOver } from './selection'

const NATURAL = new Map<string, { width: number; height: number }>()
const BROKEN = new Set<string>()
const DRAG_START = 3
function displayWidth(spec: ImageSpec, natural: number | undefined): string {
  if (spec.zoom !== 100) return natural ? `${Math.round((natural * spec.zoom) / 100)}px` : `${spec.zoom}%`
  return spec.width ? `${spec.width}px` : ''
}
const percentOf = (spec: ImageSpec, natural: number | undefined): number =>
  spec.width && natural ? Math.round((spec.width / natural) * 100) : spec.zoom
function showSize(target: HTMLElement, zoom: number, natural: number | undefined): void {
  const parts = natural ? [`${zoom}%`, `${Math.round((natural * zoom) / 100)}px`] : [`${zoom}%`]
  target.replaceChildren(
    ...parts.map((text) => {
      const part = document.createElement('span')
      part.textContent = text
      return part
    }),
  )
}
function icon(paths: string[]): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 14 14')
  for (const d of paths) {
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    shape.setAttribute('d', d)
    svg.append(shape)
  }
  return svg
}
const ICONS = {
  open: ['M6 2.5H2.5V6', 'M8 2.5h3.5V6', 'M6 11.5H2.5V8', 'M8 11.5h3.5V8'],
  link: ['M5.5 8.5l3-3', 'M6.5 4.5l1-1a2.1 2.1 0 013 3l-1 1', 'M7.5 9.5l-1 1a2.1 2.1 0 01-3-3l1-1'],
  copied: ['M2.5 7.5l3 3 6-6'],
  source: ['M4.5 4L2 7l2.5 3', 'M9.5 4L12 7l-2.5 3'],
  trash: ['M2.5 4h9', 'M5.5 4V2.5h3V4', 'M4 4l.5 7.5h5L10 4'],
  missing: ['M2 3.5h10v7H2z', 'M4 9l2.5-3 2 2 1.5-1.5L11.5 9', 'M4.5 5.5h.01'],
}
export interface Parts {
  frame: HTMLElement
  box: HTMLElement
  image: HTMLImageElement
  missing: HTMLElement
  size: HTMLButtonElement
  badge: HTMLElement
  tools: HTMLElement
}
const PARTS = new WeakMap<HTMLElement, Parts>()
export const partsOf = (frame: HTMLElement): Parts | null => PARTS.get(frame) ?? null
export function imageOfFrame(view: EditorView, frame: HTMLElement): ImageSpan | null {
  if (!view.contentDOM.contains(frame)) return null
  return imageAt(view.state, view.posAtDOM(frame))
}
function select(view: EditorView, image: ImageSpan, extend = false) {
  const current = view.state.selection.main
  const selection = extend
    ? EditorSelection.range(current.anchor, current.anchor <= image.from ? image.to : image.from)
    : selectionOver(image)
  view.dispatch({ selection, userEvent: 'select.image' })
  view.focus()
}
function rewritten(state: EditorState, image: ImageSpan, next: ImageSpec, userEvent: string): TransactionSpec {
  const written = image.tag ?? image
  const original = state.doc.sliceString(written.from, written.to)
  const insert = /^<img\b/i.test(original) ? retag(original, next) : imageMarkup(next, image.tag !== undefined)
  const wasSelected = selectedImage(state)?.from === image.from
  const changes = state.changes({ from: written.from, to: written.to, insert })
  return {
    changes,
    selection: wasSelected ? EditorSelection.range(image.from, changes.mapPos(image.to, 1)) : undefined,
    userEvent,
  }
}
export function repointed(state: EditorState, image: ImageSpan, src: string): TransactionSpec {
  const { alt, title, zoom, width } = image
  const next: ImageSpec = { src, alt, title, zoom, ...(width ? { width, size: `|${width}` } : {}) }
  return rewritten(state, image, next, 'input.image.crop')
}
function rewrite(view: EditorView, image: ImageSpan, next: ImageSpec, userEvent: string) {
  view.dispatch(rewritten(view.state, image, next, userEvent))
}
function remove(view: EditorView, image: ImageSpan) {
  view.focus()
  view.dispatch({
    changes: { from: image.from, to: image.to, insert: '' },
    selection: EditorSelection.cursor(image.from),
    userEvent: 'delete.image',
  })
}
export class ImageWidget extends OrdenWidget {
  constructor(
    readonly spec: ImageSpec,
    readonly address: string,
    private readonly note: string | null = null,
  ) {
    super()
  }
  override eq(other: ImageWidget) {
    const a = this.spec
    const b = other.spec
    return (
      this.address === other.address &&
      this.note === other.note &&
      a.src === b.src &&
      a.alt === b.alt &&
      a.title === b.title &&
      a.zoom === b.zoom &&
      a.width === b.width
    )
  }
  private framed(landed: (found: boolean) => void) {
    const frame = document.createElement('span')
    frame.className = 'orden-image-frame is-loading'
    frame.contentEditable = 'false'
    const box = document.createElement('span')
    box.className = 'orden-image-box'
    frame.append(box)
    const image = document.createElement('img')
    image.className = 'orden-image'
    image.draggable = false
    box.append(image)
    const missing = document.createElement('span')
    missing.className = 'orden-image-missing'
    missing.title = 'Image not found'
    const path = document.createElement('span')
    missing.append(icon(ICONS.missing), path)
    box.append(missing)
    const src = this.address
    frame.dataset.src = src
    const known = NATURAL.get(src)
    if (known) {
      image.width = known.width
      image.height = known.height
      frame.classList.remove('is-loading')
    } else if (BROKEN.has(src)) {
      frame.classList.replace('is-loading', 'is-broken')
    }
    image.addEventListener('load', () => {
      BROKEN.delete(src)
      NATURAL.set(src, { width: image.naturalWidth, height: image.naturalHeight })
      if (!known) frame.classList.add('is-fresh')
      frame.classList.remove('is-loading', 'is-broken')
      landed(true)
    })
    image.addEventListener('error', () => {
      BROKEN.add(src)
      frame.classList.remove('is-loading')
      frame.classList.add('is-broken')
      landed(false)
    })
    return { frame, box, image, missing: path }
  }
  still(landed: (found: boolean) => void, src = this.address): HTMLElement {
    const { frame, box, image, missing } = this.framed((found) => {
      this.dress(image, missing, this.spec)
      landed(found)
    })
    this.dress(image, missing, this.spec)
    this.mark(box)
    image.src = src
    return frame
  }
  toDOM(view: EditorView) {
    const { frame, box, image, missing } = this.framed((found) => {
      if (found) this.sync(frame, imageOfFrame(view, frame) ?? this.spec)
    })
    for (const corner of ['nw', 'ne', 'sw', 'se']) {
      const handle = document.createElement('span')
      handle.className = 'orden-image-handle'
      handle.dataset.corner = corner
      handle.title = 'Drag to resize'
      handle.addEventListener('pointerdown', (event) => this.startResize(event, view, frame, handle))
      box.append(handle)
    }
    const badge = document.createElement('span')
    badge.className = 'orden-image-badge'
    box.append(badge)
    const toolbar = this.toolbar(view, frame)
    box.append(toolbar.tools)
    PARTS.set(frame, {
      frame,
      box,
      image,
      missing,
      size: toolbar.size,
      badge,
      tools: toolbar.tools,
    })
    pressedByPointer(
      frame,
      (event) => {
        event.preventDefault()
        const current = imageOfFrame(view, frame)
        if (current) select(view, current, event.shiftKey)
      },
      (event) => this.inToolbar(event),
    )
    frame.addEventListener('mousedown', (event) => {
      if (!this.inToolbar(event)) event.preventDefault()
    })
    frame.addEventListener('dragstart', (event) => event.preventDefault())
    box.addEventListener('dblclick', (event) => {
      if (this.inToolbar(event) || frame.classList.contains('is-broken')) return
      event.preventDefault()
      const current = imageOfFrame(view, frame)
      if (current) void import('./lightbox').then((one) => one.openLightbox(image.src, current.alt, view))
    })
    this.sync(frame, this.spec)
    this.mark(box)
    image.src = this.address
    return frame
  }
  override updateDOM(frame: HTMLElement): boolean {
    if (frame.dataset.src !== this.address) return false
    const parts = partsOf(frame)
    if (parts) this.mark(parts.box)
    return this.sync(frame, this.spec)
  }
  private mark(box: HTMLElement) {
    const shown = box.querySelector<HTMLElement>(':scope > .orden-image-owed')
    box.parentElement?.classList.toggle('is-owed', this.note !== null)
    if (this.note === null) {
      shown?.remove()
      return
    }
    const owed = shown ?? box.appendChild(document.createElement('span'))
    owed.className = 'orden-image-owed'
    owed.title = this.note
    owed.setAttribute('aria-label', this.note)
  }
  private dress(picture: HTMLImageElement, missing: HTMLElement, image: ImageSpec): number | undefined {
    const natural = NATURAL.get(this.address)?.width
    picture.alt = image.alt
    picture.title = image.title
    picture.style.width = displayWidth(image, natural)
    missing.textContent = image.src
    return natural
  }
  private sync(frame: HTMLElement, image: ImageSpec): boolean {
    const parts = partsOf(frame)
    if (!parts) return false
    const natural = this.dress(parts.image, parts.missing, image)
    showSize(parts.size, percentOf(image, natural), natural)
    const plain = image.zoom === 100 && !image.width
    parts.size.disabled = plain
    parts.size.title = plain ? '' : 'Reset size'
    return true
  }
  private inToolbar(event: Event): boolean {
    const target = event.target
    return target instanceof Element && target.closest('.orden-image-tools') !== null
  }
  private toolbar(view: EditorView, frame: HTMLElement): { tools: HTMLElement; size: HTMLButtonElement } {
    const tools = document.createElement('span')
    tools.className = 'orden-image-tools'
    const button = (className: string, title: string, content: Node | string, action: (image: ImageSpan) => void) => {
      const control = document.createElement('button')
      control.type = 'button'
      control.className = `orden-image-tool ${className}`
      control.title = title
      control.setAttribute('aria-label', title)
      control.append(content)
      control.addEventListener('pointerdown', (event) => {
        event.preventDefault()
        event.stopPropagation()
      })
      control.addEventListener('mousedown', (event) => event.preventDefault())
      control.addEventListener('click', (event) => {
        event.preventDefault()
        const current = imageOfFrame(view, frame)
        if (current) action(current)
      })
      tools.append(control)
      return control
    }
    const size = button('orden-image-size', '', '', (image) => {
      if (image.zoom !== 100 || image.width) rewrite(view, image, withZoom(image, 100, 0), 'input.image.resize')
      view.focus()
    })
    button('orden-image-open', 'Open image', icon(ICONS.open), (image) => {
      const picture = partsOf(frame)?.image
      if (picture && !frame.classList.contains('is-broken'))
        void import('./lightbox').then((one) => one.openLightbox(picture.src, image.alt, view))
    })
    const copy = button('orden-image-copy', 'Copy link', icon(ICONS.link), (image) => {
      navigator.clipboard
        .writeText(image.src)
        .then(() => {
          copy.classList.add('is-copied')
          copy.title = 'Copied'
          copy.replaceChildren(icon(ICONS.copied))
          window.setTimeout(() => {
            copy.classList.remove('is-copied')
            copy.title = 'Copy link'
            copy.replaceChildren(icon(ICONS.link))
          }, 1400)
        })
        .catch(() => undefined)
    })
    button('orden-image-source', 'Edit markdown', icon(ICONS.source), (image) => {
      view.focus()
      view.dispatch({
        selection: EditorSelection.cursor(sourceCaret(view.state, image)),
        scrollIntoView: true,
        userEvent: 'select',
      })
    })
    button('orden-image-delete', 'Delete image', icon(ICONS.trash), (image) => remove(view, image))
    return { tools, size }
  }
  private startResize(event: PointerEvent, view: EditorView, frame: HTMLElement, handle: HTMLElement) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const image = imageOfFrame(view, frame)
    const parts = partsOf(frame)
    if (!image || !parts) return
    const remembered = NATURAL.get(frame.dataset.src ?? '')?.width ?? 0
    const natural = remembered > 0 ? remembered : parts.image.naturalWidth
    if (!natural) return
    if (selectedImage(view.state)?.from !== image.from) select(view, image)
    const startX = event.clientX
    const startWidth = parts.image.getBoundingClientRect().width
    const lineWidth = frame.closest('.cm-line')?.getBoundingClientRect().width ?? natural
    const sign = handle.dataset.corner?.endsWith('e') ? 1 : -1
    let zoom = percentOf(image, natural)
    let dragged = false
    frame.classList.add('is-resizing')
    frame.dataset.corner = handle.dataset.corner
    showSize(parts.badge, zoom, natural)
    captured(handle, event.pointerId)
    const move = (moved: PointerEvent) => {
      if (!dragged && Math.abs(moved.clientX - startX) < DRAG_START) return
      dragged = true
      zoom = resizeTo(startWidth, sign * (moved.clientX - startX), natural, lineWidth, !moved.altKey)
      parts.image.style.width = displayWidth(withZoom(image, zoom, natural), natural)
      showSize(parts.badge, zoom, natural)
      showSize(parts.size, zoom, natural)
    }
    const finish = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', finish)
      handle.removeEventListener('pointercancel', finish)
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId)
      frame.classList.remove('is-resizing')
      delete frame.dataset.corner
      const current = imageOfFrame(view, frame)
      if (!current) return
      if (!dragged || (zoom === current.zoom && !current.width)) {
        this.sync(frame, current)
        return
      }
      rewrite(view, current, withZoom(current, zoom, natural), 'input.image.resize')
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', finish)
    handle.addEventListener('pointercancel', finish)
  }
  override ignoreEvent() {
    return true
  }
}
export function imageWidget(
  state: EditorState,
  image: ImageSpec,
  address = state.facet(imageResolver)(image.src, !!image.wikilink),
): ImageWidget {
  return new ImageWidget(image, address, state.facet(imageNotes)?.note(address) ?? null)
}
function captured(handle: HTMLElement, pointer: number): boolean {
  try {
    handle.setPointerCapture(pointer)
    return true
  } catch {
    return false
  }
}
