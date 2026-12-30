import { caretInSight } from '@orden/editor'
import { equal } from '@orden/markdown/canvas-diff'
import type { OnSight } from '@orden/editor/sight'
import { untrack } from 'svelte'
import { type Camera, graphPoint, intoSight, panned, screenPoint } from '../../camera/src/api'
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
  private readonly on: Surface
  private moved = $state.raw<(() => void) | null>(null)
  readonly show: OnSight = (at, again) => {
    const { store, host, size, strayed } = this.on
    const within = host()?.getBoundingClientRect()
    const node = store.canvas.nodes.find((one) => one.id === store.editing)
    if (!within || !node) return
    const { camera } = store
    const { width, height } = size()
    const { x, y } = strayed?.() ?? { x: 0, y: 0 }
    const [left, right] = [at.left - within.left + x, at.right - within.left + x]
    const [top, bottom] = [at.top - within.top + y, at.bottom - within.top + y]
    store.foot = graphPoint(camera, width, height, left, bottom).y
    const room = height - viewport.covered + CARD_MARGIN
    const down = (under: number) => intoSight(top, bottom + under, room, CARD_MARGIN)
    const across = intoSight(left, right, width, CARD_MARGIN)
    const next = panned(camera, -across, -down(BAR_ROOM))
    const under = barOver(next, { width, height }, store.asWritten(node)).below ? UNDER_WORDS : BAR_ROOM
    if (across || down(under)) store.pan(-across, -down(under))
    const far = Math.hypot(store.camera.x - camera.x, store.camera.y - camera.y) * camera.scale
    if (far > 1) this.moved = again
  }
  constructor(pointing: Pointing, measure: (element: HTMLElement) => void) {
    const { on } = pointing
    this.on = on
    const { store } = on
    const { tab } = store
    $effect(() => {
      const again = this.moved
      if (again) untrack(again)
    })
    $effect(() => {
      const element = on.host()
      if (!element) return
      const sized = new ResizeObserver(() => measure(element))
      sized.observe(element)
      untrack(() => measure(element))
      const coloured = () => {
        const palette = readPalette(element)
        if (!equal(palette, this.palette)) this.palette = palette
      }
      untrack(coloured)
      const themed = new MutationObserver(coloured)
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
    const look = $derived(edited?.type === 'text' ? [edited.size, edited.align].join() : edited?.id)
    let begun: string | null = null
    $effect(() => {
      const { width, height } = on.size()
      const begins = begun !== store.editing
      begun = store.editing
      if (look === undefined || !width || height <= viewport.covered) return
      untrack(() => {
        if (viewport.touch && edited) store.comesNear?.(edited)
        if (views.writing && (viewport.touch || !begins)) caretInSight(views.writing)
      })
    })
  }
}
