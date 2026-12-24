import type { EditorView } from '@codemirror/view'
import { COVER_MIDDLE, COVER_POSITION_KEY, type Cover, coverOf } from '@orden/markdown/cover'
import { frontMatterEdit } from '@orden/markdown/front-matter'
import { element } from '../element'
import { applied, clearOfBlock } from './front-matter'
import { coverMover, keptCover } from './kept-cover'
import { OrdenWidget } from './widget'

const STEP = 5
const inside = (value: number): number => Math.min(100, Math.max(0, Math.round(value)))
const shownCover = (view: EditorView): Cover | null => keptCover(view.state) ?? coverOf(view.state.doc.toString())
function writePosition(view: EditorView, position: number) {
  const mover = view.state.facet(coverMover)
  if (keptCover(view.state) && mover) {
    mover(position)
    return
  }
  const source = view.state.doc.toString()
  const edit = frontMatterEdit(source, COVER_POSITION_KEY, position)
  if (!edit) return
  const keep = clearOfBlock(view, applied(source, edit))
  view.dispatch({
    changes: edit,
    ...(keep ? { selection: keep } : {}),
    userEvent: 'input.cover.position',
  })
}
export class CoverWidget extends OrdenWidget {
  constructor(
    private readonly cover: Cover,
    private readonly address: string,
  ) {
    super(address, cover.src, cover.position)
  }
  override get estimatedHeight() {
    return 230
  }
  override updateDOM(host: HTMLElement): boolean {
    const picture = host.querySelector('img')
    const handle = host.querySelector('.orden-cover-drag')
    if (!picture || !handle) return false
    if (picture.getAttribute('src') !== this.address) return false
    picture.style.objectPosition = `50% ${this.cover.position}%`
    handle.setAttribute('aria-valuenow', String(this.cover.position))
    return true
  }
  toDOM(view: EditorView) {
    const picture = element('img', '', { src: this.address, alt: '', draggable: 'false' })
    const handle = element('div', 'orden-cover-drag', {
      tabindex: 0,
      role: 'slider',
      title: 'Drag to reposition',
      'aria-label': 'Drag to reposition',
      'aria-valuemin': 0,
      'aria-valuemax': 100,
      'aria-orientation': 'vertical',
    })
    const host = element('div', 'orden-cover-block', {}, element('div', 'orden-cover', {}, picture, handle))
    let from = this.cover.position
    let at: number | null = null
    const show = (position: number) => {
      picture.style.objectPosition = `50% ${position}%`
      handle.setAttribute('aria-valuenow', String(position))
    }
    show(from)
    const draggedTo = (start: number, event: PointerEvent) =>
      inside(from + ((start - event.clientY) / (picture.clientHeight || 1)) * 100)
    const lifted = (event: PointerEvent) => {
      if (at === null) return
      const landed = draggedTo(at, event)
      at = null
      handle.releasePointerCapture(event.pointerId)
      if (landed !== from) writePosition(view, landed)
      from = landed
    }
    handle.addEventListener('pointerdown', (event) => {
      if (view.state.readOnly || event.button !== 0) return
      event.preventDefault()
      at = event.clientY
      from = shownCover(view)?.position ?? COVER_MIDDLE
      handle.setPointerCapture(event.pointerId)
    })
    handle.addEventListener('pointermove', (event) => {
      if (at !== null) show(draggedTo(at, event))
    })
    handle.addEventListener('pointerup', lifted)
    handle.addEventListener('pointercancel', () => {
      if (at === null) return
      at = null
      show(from)
    })
    handle.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowUp' ? STEP : event.key === 'ArrowDown' ? -STEP : 0
      if (step === 0 || view.state.readOnly) return
      event.preventDefault()
      const now = inside((shownCover(view)?.position ?? COVER_MIDDLE) + step)
      show(now)
      writePosition(view, now)
    })
    const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => view.requestMeasure()) : null
    resized?.observe(host)
    this.onDestroy(host, () => resized?.disconnect())
    return host
  }
}
