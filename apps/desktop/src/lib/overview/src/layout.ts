import { type Frame, panesIn, placesIn, type Split } from '../../panes/src/api'

export const least = (all: readonly number[]): number => all.reduce((one, more) => Math.min(one, more), Infinity)
export const most = (all: readonly number[]): number => all.reduce((one, more) => Math.max(one, more), -Infinity)
export interface Point {
  x: number
  y: number
}
export interface Size {
  w: number
  h: number
}
export interface Box extends Point, Size {}
export interface Slot extends Box {
  id: string
  paneId: string
}
export interface Seam {
  id: string
  along: 'row' | 'column'
  from: Point
  to: Point
}
export interface Panes {
  tabsOf: (paneId: string) => readonly string[]
  sizeOf: (paneId: string) => Size | null
}
export function paneSizes(frame: Frame, { w, h }: Size): Map<string, Size> {
  const places = placesIn(frame, { width: w, height: h })
  return new Map(places.map(({ pane, width, height }) => [pane.id, { w: width, h: height }]))
}
const GAP = 28
const ROW_GAP = 60
const SEAM_GAP = 56
export const WIDEST = 0.46
const NARROWEST = 3 / 7
const TALLEST = 3 / 4
const widestIn = ({ w }: Size): number => Math.min(w * WIDEST, (w - GAP) / 2)
export const windowOf = ({ w, h }: Size, screen: number): Size => ({ w, h: Math.min(h, screen * TALLEST) })
export function gridFor(count: number, shape: number, room: Size, widest: number) {
  let best = { across: 1, down: Infinity, w: 0 }
  for (let across = 1; across <= Math.max(count, 1); across++) {
    const down = Math.ceil(count / across)
    const byWidth = (room.w - (across - 1) * GAP) / across
    const byHeight = ((room.h - (down - 1) * ROW_GAP) / down) * shape
    const w = Math.min(byWidth, byHeight, widest)
    if (w > best.w + 0.5 || (w > best.w - 0.5 && down < best.down)) best = { across, down, w }
  }
  return best
}
function fitted(paneId: string, room: Box, panes: Panes, widest: number) {
  const ids = panes.tabsOf(paneId)
  const real = panes.sizeOf(paneId)
  const shape = real ? real.w / real.h : 16 / 10
  return { ids, real, shape, ...gridFor(ids.length, shape, room, widest) }
}
function grid(paneId: string, room: Box, panes: Panes, widest: number, scale: number): Slot[] {
  const { ids, real, shape, across, w: most } = fitted(paneId, room, panes, widest)
  const w = real ? Math.min(most, real.w * scale) : most
  const h = w / shape
  const down = Math.ceil(ids.length / across)
  const top = room.y + (room.h - down * h - (down - 1) * ROW_GAP) / 2
  return ids.map((id, index) => {
    const row = Math.floor(index / across)
    const inRow = row === down - 1 ? ids.length - row * across : across
    const left = room.x + (room.w - inRow * w - (inRow - 1) * GAP) / 2
    return { id, paneId, x: left + (index % across) * (w + GAP), y: top + row * (h + ROW_GAP), w, h }
  })
}
export function around([first, ...rest]: readonly Box[]): Box | null {
  if (!first) return null
  return rest.reduce((all, one) => {
    const [x, y] = [Math.min(all.x, one.x), Math.min(all.y, one.y)]
    return { x, y, w: Math.max(all.x + all.w, one.x + one.w) - x, h: Math.max(all.y + all.h, one.y + one.h) - y }
  }, first)
}
function roomsOf({ along, parts }: Split, room: Box, panes: Panes): { frame: Frame; room: Box }[] {
  const wanted = parts.map(({ frame }) =>
    Math.sqrt(Math.max(panesIn(frame).flatMap((one) => panes.tabsOf(one.id)).length, 1)),
  )
  const heaviest = most(wanted)
  const weights = wanted.map((one) => Math.max(one, heaviest * NARROWEST))
  const across = along === 'row'
  const length = (across ? room.w : room.h) - SEAM_GAP * (parts.length - 1)
  const each = length / weights.reduce((sum, one) => sum + one, 0)
  let from = across ? room.x : room.y
  return parts.map(({ frame }, at) => {
    const long = each * (weights[at] ?? 0)
    const box = across ? { ...room, x: from, w: long } : { ...room, y: from, h: long }
    from += long + SEAM_GAP
    return { frame, room: box }
  })
}
export function fitOf(frame: Frame, room: Box, panes: Panes, widest = widestIn(room)): number {
  if (frame.kind !== 'pane')
    return least(roomsOf(frame, room, panes).map((one) => fitOf(one.frame, one.room, panes, widest)))
  const { ids, real, w } = fitted(frame.id, room, panes, widest)
  return real && ids.length ? w / real.w : Infinity
}
const SMALLEST = 120
export function pageFor(frames: readonly Frame[], screen: Size, panes: Panes) {
  const fit = (h: number) => least(frames.map((frame) => fitOf(frame, { x: 0, y: 0, w: screen.w, h }, panes)))
  const used = frames.flatMap((frame) => panesIn(frame)).filter((one) => panes.tabsOf(one.id).length > 0)
  const widest = most(used.map((one) => panes.sizeOf(one.id)?.w ?? 0))
  const wanted = Math.min(SMALLEST / Math.max(widest, 1), fit(1e6) * 0.99)
  let h = screen.h
  while (fit(h) < wanted) h *= 1.1
  const scale = fit(h)
  return { h, scale, window: Number.isFinite(scale) ? scale * widest : screen.w }
}
export function lay(
  frame: Frame,
  room: Box,
  panes: Panes,
  scale = fitOf(frame, room, panes),
  widest = widestIn(room),
): Slot[] {
  if (frame.kind === 'pane') return grid(frame.id, room, panes, widest, scale)
  return roomsOf(frame, room, panes).flatMap((one) => lay(one.frame, one.room, panes, scale, widest))
}
export function seamsAmong(frame: Frame, slots: readonly Slot[]): Seam[] {
  if (frame.kind === 'pane') return []
  const { id, along } = frame
  const across = along === 'row'
  const boxes = frame.parts
    .flatMap((part) => {
      const ids = new Set(panesIn(part.frame).map((one) => one.id))
      return around(slots.filter((one) => ids.has(one.paneId))) ?? []
    })
    .sort((a, b) => (across ? a.x - b.x : a.y - b.y))
  const seams = boxes.slice(1).flatMap((hi, at): Seam[] => {
    const lo = boxes[at]
    const reach = lo && around([lo, hi])
    if (!reach) return []
    const gap = across ? hi.x - (lo.x + lo.w) : hi.y - (lo.y + lo.h)
    if (gap < SEAM_GAP / 3) return []
    const from = across ? { x: hi.x - gap / 2, y: reach.y } : { x: reach.x, y: hi.y - gap / 2 }
    const to = across ? { x: from.x, y: reach.y + reach.h } : { x: reach.x + reach.w, y: from.y }
    return [{ id: `${id}-${at}`, along, from, to }]
  })
  return [...frame.parts.flatMap((one) => seamsAmong(one.frame, slots)), ...seams]
}
export function seamPath({ along, from, to }: Seam): string {
  const bow = Math.min(SEAM_GAP / 3, Math.hypot(to.x - from.x, to.y - from.y) / 10)
  const [dx, dy] = along === 'row' ? [bow, 0] : [0, bow]
  const n = (value: number) => Math.round(value * 10) / 10
  const at = (t: number, by: number) =>
    `${n(from.x + (to.x - from.x) * t + dx * by)} ${n(from.y + (to.y - from.y) * t + dy * by)}`
  return `M${at(0, 0)} C${at(1 / 3, 1)} ${at(2 / 3, -1)} ${at(1, 0)}`
}
