import { type Frame, panesIn, placesIn, type Split } from '../../panes/src/api'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export interface Slot extends Box {
  id: string
  paneId: string
}
export interface Seam {
  id: string
  along: 'row' | 'column'
  from: { x: number; y: number }
  to: { x: number; y: number }
}
export interface Size {
  w: number
  h: number
}
export interface Panes {
  tabsOf: (paneId: string) => readonly string[]
  shapeOf: (paneId: string) => number
  sizeOf?: (paneId: string) => Size | null
  named?: number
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
const weightOf = (frame: Frame, panes: Panes): number =>
  Math.sqrt(Math.max(panesIn(frame).flatMap((one) => panes.tabsOf(one.id)).length, 1))
export function gridFor(count: number, shape: number, room: Box, widest: number, rowGap = ROW_GAP) {
  let best = { across: 1, w: 0 }
  for (let across = 1; across <= Math.max(count, 1); across++) {
    const down = Math.ceil(count / across)
    const byWidth = (room.w - (across - 1) * GAP) / across
    const byHeight = ((room.h - (down - 1) * rowGap) / down) * shape
    const w = Math.min(byWidth, byHeight, widest)
    if (w > best.w + 0.5) best = { across, w }
  }
  return best
}
function fitted(paneId: string, room: Box, panes: Panes, widest: number) {
  const shape = panes.shapeOf(paneId)
  const rowGap = Math.max(ROW_GAP, panes.named ?? 0)
  return { shape, rowGap, ...gridFor(panes.tabsOf(paneId).length, shape, room, widest, rowGap) }
}
function grid(paneId: string, room: Box, panes: Panes, widest: number, scale: number): Slot[] {
  const ids = panes.tabsOf(paneId)
  const fit = fitted(paneId, room, panes, widest)
  const { shape, rowGap, across } = fit
  const real = panes.sizeOf?.(paneId)
  const w = real && real.w > 0 ? Math.min(fit.w, real.w * scale) : fit.w
  const h = w / shape
  const down = Math.ceil(ids.length / across)
  const tall = down * h + (down - 1) * rowGap
  const top = room.y + (room.h - tall) / 2
  return ids.map((id, index) => {
    const row = Math.floor(index / across)
    const inRow = row === down - 1 ? ids.length - row * across : across
    const wide = inRow * w + (inRow - 1) * GAP
    const left = room.x + (room.w - wide) / 2
    return {
      id,
      paneId,
      x: left + (index % across) * (w + GAP),
      y: top + row * (h + rowGap),
      w,
      h,
    }
  })
}
export function around(slots: readonly Box[]): Box | null {
  if (!slots.length) return null
  const x = slots.map((one) => one.x).reduce((low, one) => Math.min(low, one), Infinity)
  const y = slots.map((one) => one.y).reduce((low, one) => Math.min(low, one), Infinity)
  const right = slots.map((one) => one.x + one.w).reduce((high, one) => Math.max(high, one), -Infinity)
  const bottom = slots.map((one) => one.y + one.h).reduce((high, one) => Math.max(high, one), -Infinity)
  return { x, y, w: right - x, h: bottom - y }
}
function roomsOf({ along, parts }: Split, room: Box, panes: Panes): { frame: Frame; room: Box }[] {
  const wanted = parts.map((one) => weightOf(one.frame, panes))
  const heaviest = wanted.reduce((high, one) => Math.max(high, one), 0)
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
export function fitOf(frame: Frame, room: Box, panes: Panes, widest = room.w * WIDEST): number {
  if (frame.kind === 'pane') {
    const real = panes.sizeOf?.(frame.id)
    if (!real || real.w <= 0 || !panes.tabsOf(frame.id).length) return Number.POSITIVE_INFINITY
    return fitted(frame.id, room, panes, widest).w / real.w
  }
  return roomsOf(frame, room, panes).reduce(
    (least, one) => Math.min(least, fitOf(one.frame, one.room, panes, widest)),
    Number.POSITIVE_INFINITY,
  )
}
function layIn(frame: Frame, room: Box, panes: Panes, widest: number, scale: number): Slot[] {
  if (frame.kind === 'pane') return grid(frame.id, room, panes, widest, scale)
  return roomsOf(frame, room, panes).flatMap((one) => layIn(one.frame, one.room, panes, widest, scale))
}
export const lay = (frame: Frame, room: Box, panes: Panes, scale = fitOf(frame, room, panes)): Slot[] =>
  layIn(frame, room, panes, room.w * WIDEST, scale)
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
    const middle = across ? hi.x - gap / 2 : hi.y - gap / 2
    const ends = across
      ? { from: { x: middle, y: reach.y }, to: { x: middle, y: reach.y + reach.h } }
      : { from: { x: reach.x, y: middle }, to: { x: reach.x + reach.w, y: middle } }
    return [{ id: `${id}-${at}`, along, ...ends }]
  })
  return [...frame.parts.flatMap((one) => seamsAmong(one.frame, slots)), ...seams]
}
export function seamPath(seam: Seam): string {
  const { from, to } = seam
  const bow = Math.min(SEAM_GAP / 3, Math.hypot(to.x - from.x, to.y - from.y) / 10)
  const [dx, dy] = seam.along === 'row' ? [bow, 0] : [0, bow]
  const third = (t: number) => ({
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
  })
  const c1 = third(1 / 3)
  const c2 = third(2 / 3)
  const n = (value: number) => Math.round(value * 10) / 10
  return (
    `M${n(from.x)} ${n(from.y)} ` +
    `C${n(c1.x + dx)} ${n(c1.y + dy)} ${n(c2.x - dx)} ${n(c2.y - dy)} ${n(to.x)} ${n(to.y)}`
  )
}
