import { untrack } from 'svelte'
import { type Camera, intoSight, screenPoint } from '../../camera/src/api'
import { rooms } from '../../collab/src/api'
import { type Box, type Palette, readPalette } from '../../plane/src/api'
import { placeOf, trustsHtmlIn } from '../../sharing/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { viewport } from '../../ui-kit/src/api'
import { holdFreeScroll } from './free-scroll'
import type { Pointing } from './pointing.svelte'
import type { CanvasStore } from './store.svelte'
import { textHeight } from './text-height'

const CARD_MARGIN = 24
const BAR_ROOM = 72
interface Size {
  width: number
  height: number
}
function screenBox(camera: Camera, { width, height }: Size, box: Box) {
  const seen = (across: number, down: number) =>
    screenPoint(camera, width, height, { x: box.x + box.width * across, y: box.y + box.height * down })
  const [middle, corner, next] = [seen(0.5, 0.5), seen(0, 0), seen(1, 0)]
  const tall = Math.max(Math.abs(corner.y - middle.y), Math.abs(next.y - middle.y))
  return { middle: middle.x, top: middle.y - tall, bottom: middle.y + tall }
}
export function barOver(camera: Camera, size: Size, box: Box): { at: { x: number; y: number }; below: boolean } {
  const { middle, top, bottom } = screenBox(camera, size, box)
  const below = top < BAR_ROOM
  const lowest = size.height - viewport.covered - BAR_ROOM
  return { at: { x: middle, y: below ? Math.min(bottom, lowest) : top }, below }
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
      store.heightOf = (node) => textHeight(element, node, { path: placeOf(note), trusted: trustsHtmlIn(note) })
      return () => {
        sized.disconnect()
        themed.disconnect()
        store.heightOf = null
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
    $effect(() => holdFreeScroll())
    $effect(() => {
      const id = store.editing
      const { width, height } = on.size()
      const room = height - viewport.covered
      if (id === null || !viewport.touch || room <= 0) return
      const { typing } = viewport
      untrack(() => {
        const node = store.canvas.nodes.find((one) => one.id === id)
        if (!node) return
        store.comesNear?.(node)
        if (!typing) return
        const { top, bottom } = screenBox(store.camera, { width, height }, node)
        const by = intoSight(top - BAR_ROOM, bottom, room, CARD_MARGIN)
        if (by) store.pan(0, -by)
      })
    })
  }
}
