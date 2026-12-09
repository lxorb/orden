import type { EditorView, Tooltip, TooltipView } from '@codemirror/view'
import type { LinkSpan } from './at'

export interface Pointed {
  element: Element
  from: number
  to: number
  link: LinkSpan | null
  footnote: string | null
}
type Create = (view: EditorView) => TooltipView
const under = new WeakMap<EditorView, Pointed>()
const beside = new WeakMap<Pointed, { create: Create; placed: Create }>()
export function pointAt(view: EditorView, pointed: Pointed | null) {
  if (pointed) under.set(view, pointed)
  else under.delete(view)
}
export function pointedAt(view: EditorView, pos: number): Pointed | null {
  const pointed = under.get(view)
  return pointed?.element.isConnected && pos >= pointed.from && pos <= pointed.to ? pointed : null
}
export interface Hovered extends Tooltip {
  create: Create
}
export function shownBeside(pointed: Pointed | null, tooltip: Hovered): Tooltip {
  if (!pointed) return tooltip
  const { create } = tooltip
  const held = beside.get(pointed)
  const placed: Create =
    held?.create === create
      ? held.placed
      : (view) => ({ ...create(view), getCoords: () => pointed.element.getBoundingClientRect() })
  beside.set(pointed, { create, placed })
  return { ...tooltip, pos: pointed.from, end: pointed.to, create: placed }
}
