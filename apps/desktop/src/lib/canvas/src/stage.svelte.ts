import { untrack } from 'svelte'
import { type Camera, graphPoint, intoSight, screenPoint } from '../../camera/src/api'
import { rooms } from '../../collab/src/api'
import { views } from '../../panes/src/api'
import { type Box, type Palette, readPalette } from '../../plane/src/api'
import { placeOf, trustsHtmlIn } from '../../sharing/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { viewport } from '../../ui-kit/src/api'
import type { Pointing, Surface } from './pointing.svelte'
import type { CanvasStore } from './store.svelte'
import { wordsSize } from './words-size'

const CARD_MARGIN = 24
const BAR_ROOM = 72
export const UNDER_WORDS = 136
interface Size {
  width: number
  height: number
}
type Edges = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
function screenBox(camera: Camera, { width, height }: Size, box: Box, lean = 0.5) {
  const seen = (across: number, down: number) =>
    screenPoint(camera, width, height, { x: box.x + box.width * across, y: box.y + box.height * down })
  const [held, middle, corner, next] = [seen(lean, 0.5), seen(0.5, 0.5), seen(0, 0), seen(1, 0)]
  const tall = Math.max(Math.abs(corner.y - middle.y), Math.abs(next.y - middle.y))
  return { x: held.x, top: middle.y - tall, bottom: middle.y + tall }
}
export interface BarPlace {
  at: { x: number; y: number }
  lean: number
  below: boolean
}
export function barOver(camera: Camera, size: Size, box: Box, lean = 0.5): BarPlace {
  const { x, top, bottom } = screenBox(camera, size, box, lean)
  const below = top < BAR_ROOM
  const lowest = size.height - viewport.covered - UNDER_WORDS + CARD_MARGIN
  return { at: { x, y: below ? Math.min(bottom, lowest) : top }, lean, below }
}
function caretIn({ host, strayed }: Surface): Edges | null {
  const view = views.writing
  const within = host()
  if (!view || !within?.contains(view.dom)) return null
  const at = view.coordsAtPos(view.state.selection.main.head)
  if (!at) return null
  const { left, top } = within.getBoundingClientRect()
  const { x, y } = strayed?.() ?? { x: 0, y: 0 }
  return { left: at.left - left + x, right: at.right - left + x, top: at.top - top + y, bottom: at.bottom - top + y }
}
export function undoKeys(store: CanvasStore, event: KeyboardEvent): boolean {
  const undo = shortcuts.pressed('edit.undo', event)
  if (!undo && !shortcuts.pressed('edit.redo', event) && !shortcuts.pressed('edit.redo.alt', event)) return false
  event.preventDefault()
  if (undo) store.undo()
  else store.redo()
  return true
}
export class Stage {
  palette = $state.raw<Palette>({})
  constructor(pointing: Pointing, measure: (element: HTMLElement) => void) {
    const { on } = pointing
    const { store } = on
    const { tab } = store
    $effect(() => {
      const element = on.host()
      if (!element) return
      const sized = new ResizeObserver(() => measure(element))
      sized.observe(element)
      untrack(() => measure(element))
      this.palette = readPalette(element)
      const themed = new MutationObserver(() => (this.palette = readPalette(element)))
      themed.observe(document.documentElement, { attributeFilter: ['class', 'style', 'data-theme'] })
      const { note } = tab
      store.words = {
        size: (node) => wordsSize(element, node, { path: placeOf(note), trusted: trustsHtmlIn(note) }),
        sight: () => {
          const { x, y, scale } = store.camera
          const { width, height } = on.size()
          const [across, down] = [(width - 2 * CARD_MARGIN) / scale, height / scale]
          return { x: x - across / 2, y: y - down / 2, width: across, height: down }
        },
      }
      return () => {
        sized.disconnect()
        themed.disconnect()
        store.words = null
      }
    })
    $effect(() => {
      rooms.drawing(tab.note.key, store.plane)
      return () => {
        store.gone()
        if (!store.plane.views.length) rooms.drawing(tab.note.key, null)
      }
    })
    $effect(() => store.plane.shared?.hand(pointing.at, pointing.live))
    const edited = $derived(store.canvas.nodes.find((one) => one.id === store.editing))
    const written = $derived.by(() => {
      if (edited?.type === 'text') return [edited.size, edited.align, edited.text].join()
      return edited?.type === 'shape' ? (edited.text ?? '') : null
    })
    $effect(() => {
      const size = on.size()
      const room = size.height - viewport.covered
      if (store.editing === null || written === null || room <= 0) return
      untrack(() => {
        const [node, was] = [edited, store.camera]
        if (!node) return
        if (viewport.touch) store.comesNear?.(node)
        const caret = store.camera === was ? caretIn(on) : null
        if (!caret) return
        store.foot = graphPoint(was, size.width, size.height, caret.left, caret.bottom).y
        const under = barOver(was, size, store.asWritten(node)).below ? UNDER_WORDS : BAR_ROOM
        const x = intoSight(caret.left, caret.right, size.width, CARD_MARGIN)
        const y = intoSight(caret.top, caret.bottom + under, room + CARD_MARGIN, CARD_MARGIN)
        if (x || y) store.pan(-x, -y)
      })
    })
  }
}
