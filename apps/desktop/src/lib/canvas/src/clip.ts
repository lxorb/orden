import { readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { type Point, subset } from '../../plane/src/api'
import { pastesMarkup } from '../../sharing/src/api'
import { run } from './actions'
import type { CanvasStore } from './store.svelte'

export const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
export const clips = (store: CanvasStore, event: ClipboardEvent): boolean =>
  !typing(event.target) && store.editing === null
export function copyPicked(store: CanvasStore, event: ClipboardEvent, ids = store.picked): boolean {
  if (!clips(store, event) || !ids.length) return false
  event.preventDefault()
  event.clipboardData?.setData('text/plain', writeCanvas(subset(store.canvas, ids)))
  return true
}
export function pasteText(store: CanvasStore, event: ClipboardEvent, at: Point, bare = false) {
  const text = event.clipboardData?.getData('text/plain').trim()
  if (!text) return
  if (pastesMarkup([...(event.clipboardData?.types ?? [])], text)) store.note.pasted = true
  event.preventDefault()
  run.paste(store, readCanvas(text), text, at, bare)
}
