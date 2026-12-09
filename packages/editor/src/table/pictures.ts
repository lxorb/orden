import type { EditorView } from '@codemirror/view'
import { imageNotes } from '../images'
import type { ImageSpec } from '../live-preview/image/markup'
import { type ImageWidget, imageWidget } from '../live-preview/image/widget'
import { element } from './cells'

interface Place {
  picture: ImageSpec
  widget: ImageWidget | null
  settled: boolean
  near: boolean
}
const keyOf = (picture: ImageSpec): string => JSON.stringify(picture)
export class CellPictures {
  private readonly places = new Map<HTMLElement, Place>()
  private readonly loaded = new Map<string, { widget: ImageWidget; src: string }>()
  private readonly waiting = new Map<HTMLElement, HTMLElement>()
  private readonly seen: IntersectionObserver | null
  private readonly unheard: (() => void) | undefined
  private frame = 0
  constructor(
    private readonly editor: EditorView,
    private readonly landed: (show: () => void) => void,
    heard: () => void,
  ) {
    this.unheard = editor.state.facet(imageNotes)?.heard(() => {
      this.moved()
      heard()
    })
    this.seen =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const { target, isIntersecting } of entries) {
                const place = this.places.get(target as HTMLElement)
                if (place) place.near = isIntersecting
              }
              this.moved()
            },
            { root: editor.scrollDOM, rootMargin: '100% 0px' },
          )
  }
  draw(picture: ImageSpec): HTMLElement {
    const host = element('span', 'orden-cell-picture')
    host.contentEditable = 'false'
    const { widget = null, src } = this.loaded.get(keyOf(picture)) ?? {}
    const place: Place = { picture, widget, settled: widget !== null, near: !this.seen }
    this.places.set(host, place)
    if (widget) host.append(widget.still((found) => found || this.lost(host, place), src))
    else {
      host.classList.add('is-waiting')
      if (picture.width) host.style.width = `${picture.width}px`
    }
    if (this.seen) this.seen.observe(host)
    else this.look(host)
    return host
  }
  moved(every = false) {
    for (const [host, place] of this.places) {
      if (!host.isConnected) this.drop(host)
      else if (place.near) this.look(host, every)
    }
  }
  private lost(host: HTMLElement, place: Place) {
    this.loaded.delete(keyOf(place.picture))
    place.widget = null
    place.settled = false
    if (place.near) this.look(host)
  }
  destroy() {
    this.unheard?.()
    this.seen?.disconnect()
    cancelAnimationFrame(this.frame)
    this.places.clear()
  }
  private drop(host: HTMLElement) {
    this.seen?.unobserve(host)
    this.places.delete(host)
    this.waiting.delete(host)
  }
  private look(host: HTMLElement, again = false) {
    const place = this.places.get(host)
    if (!place) return
    const known = place.settled && !again ? place.widget?.address : undefined
    const widget = imageWidget(this.editor.state, place.picture, known)
    if (place.widget?.eq(widget)) return
    place.widget = widget
    const drawn = widget.still((found) => {
      if (place.widget !== widget || !this.places.has(host)) return
      const image = drawn.querySelector('img')
      if (image?.naturalWidth === 1 && widget.address.startsWith('data:')) return
      place.settled = found
      if (found && image) this.loaded.set(keyOf(place.picture), { widget, src: image.src })
      this.waiting.set(host, drawn)
      this.frame ||= requestAnimationFrame(() => this.land())
    })
    drawn.hidden = true
    for (const other of [...host.children]) if (other instanceof HTMLElement && other.hidden) other.remove()
    host.append(drawn)
  }
  private land() {
    this.frame = 0
    this.landed(() => {
      for (const [host, drawn] of this.waiting) {
        host.style.width = ''
        host.classList.remove('is-waiting')
        drawn.hidden = false
        host.replaceChildren(drawn)
      }
      this.waiting.clear()
    })
  }
}
