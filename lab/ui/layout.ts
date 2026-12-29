import { isShown, isSplit, NARROWEST, tabsOf } from './state'
import type { PaneIndex, State } from './state'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Sheet extends Rect {
  scale: number
  visible: boolean
}

export interface Layout {
  strips: Record<PaneIndex, Rect | null>
  splitter: Rect | null
  sheets: Map<string, Sheet>
}

export const STRIP = matchMedia('(pointer: coarse)').matches ? 52 : 38
export const INSET = 6
const LABEL = 34
const GAP = 24
const EDGE = 40

function panes(state: State, side: number, width: number, height: number): Record<PaneIndex, Rect | null> {
  const x = side + INSET
  const room = Math.max(0, width - x - INSET)
  const tall = Math.max(0, height - STRIP - INSET)
  if (!isSplit(state)) return { 0: { x, y: STRIP, width: room, height: tall }, 1: null }
  const both = room - INSET
  const least = Math.min(NARROWEST, both / 2)
  const left = Math.round(Math.min(both - least, Math.max(least, both * state.split)))
  return {
    0: { x, y: STRIP, width: left, height: tall },
    1: { x: x + left + INSET, y: STRIP, width: both - left, height: tall },
  }
}

export function splitAt(state: State, side: number, width: number, x: number): number {
  const from = side + INSET
  return (x - from - INSET / 2) / Math.max(1, width - from - 2 * INSET)
}

function cards(state: State, side: number, width: number, height: number, own: Record<PaneIndex, Rect | null>) {
  const count = state.tabs.length
  const room = { width: width - side - 2 * EDGE, height: height - 2 * EDGE }
  const widest = Math.max(...Object.values(own).map((rect) => rect?.width ?? 0), 1)
  const tallest = Math.max(own[0]?.height ?? 1, 1)
  let best = { scale: 0, columns: 1 }
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns)
    const scale = Math.min(
      0.6,
      (room.width - (columns - 1) * GAP) / columns / widest,
      ((room.height - (rows - 1) * GAP) / rows - LABEL) / tallest,
    )
    if (scale > best.scale) best = { scale, columns }
  }
  const { scale, columns } = best
  const rows = Math.ceil(count / columns)
  const cell = { width: widest * scale, height: tallest * scale + LABEL }
  const left = side + (width - side - columns * cell.width - (columns - 1) * GAP) / 2
  const top = (height - rows * cell.height - (rows - 1) * GAP) / 2
  return (index: number, rect: Rect): Sheet => ({
    width: rect.width,
    height: rect.height,
    x: Math.round(left + (index % columns) * (cell.width + GAP) + (cell.width - rect.width * scale) / 2),
    y: Math.round(top + Math.floor(index / columns) * (cell.height + GAP)),
    scale,
    visible: true,
  })
}

export function layout(state: State, side: number, width: number, height: number): Layout {
  const own = panes(state, side, width, height)
  const sheets = new Map<string, Sheet>()
  if (state.overview) {
    const card = cards(state, side, width, height, own)
    const order = [...tabsOf(state, 0), ...tabsOf(state, 1)]
    order.forEach((tab, index) => sheets.set(tab.id, card(index, own[tab.pane] ?? own[0]!)))
    return { strips: { 0: null, 1: null }, splitter: null, sheets }
  }
  if (state.full !== 'no') {
    const all = { x: 0, y: 0, width, height, scale: 1 }
    for (const tab of state.tabs) {
      sheets.set(tab.id, { ...all, visible: isShown(state, tab) && tab.pane === state.active })
    }
    return { strips: { 0: null, 1: null }, splitter: null, sheets }
  }
  for (const tab of state.tabs) {
    sheets.set(tab.id, { ...own[tab.pane]!, scale: 1, visible: isShown(state, tab) })
  }
  const strip = (rect: Rect | null) => rect && { ...rect, y: 0, height: STRIP }
  const left = own[0]!
  return {
    strips: { 0: strip(own[0]), 1: strip(own[1]) },
    splitter: own[1] && { x: left.x + left.width, y: STRIP, width: INSET, height: left.height },
    sheets,
  }
}
