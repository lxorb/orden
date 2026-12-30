export type Along = 'row' | 'column'
export interface Pane {
  kind: 'pane'
  id: string
  activeTabId: string | null
  linked: boolean
  stacked: boolean
}
export interface Part {
  share: number
  frame: Frame
}
export interface Split {
  kind: 'split'
  id: string
  along: Along
  parts: Part[]
}
export type Frame = Pane | Split
const SPLITS_TO = { row: 320, column: 220 }
const DRAGS_TO = 220
const LENGTH = { row: 'width', column: 'height' } as const
export function pane(id: string, activeTabId: string | null = null): Pane {
  return { kind: 'pane', id, activeTabId, linked: false, stacked: false }
}
export function panesIn(frame: Frame): Pane[] {
  return frame.kind === 'pane' ? [frame] : frame.parts.flatMap((one) => panesIn(one.frame))
}
export function paneIn(frame: Frame, id: string): Pane | null {
  return panesIn(frame).find((one) => one.id === id) ?? null
}
export function paneInUse(frame: Frame, id: string): Pane {
  return paneIn(frame, id) ?? panesIn(frame)[0] ?? pane(id)
}
const shareOf = (parts: readonly Part[]): number => parts.reduce((sum, one) => sum + one.share, 0)
export const even = (frames: readonly Frame[]): Part[] => frames.map((frame) => ({ share: 1 / frames.length, frame }))
export function joined(id: string, along: Along, parts: readonly Part[]): Frame {
  const flat = parts.flatMap(({ share, frame }) =>
    frame.kind === 'split' && frame.along === along
      ? frame.parts.map((one) => ({ share: one.share * share, frame: one.frame }))
      : [{ share, frame }],
  )
  const [only] = flat
  if (only && flat.length === 1) return only.frame
  const whole = shareOf(flat)
  return { kind: 'split', id, along, parts: flat.map(({ share, frame }) => ({ share: share / whole, frame })) }
}
export function canSplit(frame: Frame, id: string, along: Along, room: Room): boolean {
  if (frame.kind === 'pane') return frame.id === id
  const length = LENGTH[along]
  const now = new Map(placesIn(frame, room).map((one) => [one.pane.id, one[length]]))
  if (!now.has(id)) return false
  const then = placesIn(withSplit(frame, id, along, pane(''), ''), room)
  return then.every((one) => one[length] >= SPLITS_TO[along] || one[length] >= (now.get(one.pane.id) ?? Infinity))
}
export function withSplit(frame: Frame, id: string, along: Along, made: Pane, split: string, near = false): Frame {
  const pair = (one: Frame) => (near ? [made, one] : [one, made])
  if (frame.kind === 'pane') return frame.id === id ? joined(split, along, even(pair(frame))) : frame
  const frames = frame.parts.map((one) => one.frame)
  if (frame.along === along && frames.some((one) => one.id === id)) {
    return { ...frame, parts: even(frames.flatMap((one) => (one.id === id ? pair(one) : [one]))) }
  }
  return eachPart(frame, (one) => withSplit(one, id, along, made, split, near))
}
function eachPart(split: Split, change: (frame: Frame) => Frame): Split {
  return { ...split, parts: split.parts.map(({ share, frame }) => ({ share, frame: change(frame) })) }
}
export function withoutPane(frame: Frame, id: string): Frame {
  if (frame.kind === 'pane') return frame
  const left = eachPart(frame, (one) => withoutPane(one, id)).parts.filter((one) => one.frame.id !== id)
  return joined(frame.id, frame.along, left)
}
export interface Desk {
  readonly frame: Frame
  readonly focusedId: string
}
export interface HeldTab {
  readonly id: string
  readonly essential: string | null
  paneId: string
}
export function settled(
  { frame, focusedId }: Desk,
  id: string,
  tabs: readonly HeldTab[],
  next: (strip: readonly string[]) => string | null,
  stands = false,
): Desk {
  const panes = panesIn(frame)
  const at = panes.findIndex((one) => one.id === id)
  const one = panes[at]
  if (!one) return { frame, focusedId }
  const held = tabs.filter((tab) => tab.paneId === id)
  const front = held.find((tab) => tab.id === one.activeTabId)
  const strip = held.filter((tab) => tab.essential === null).map((tab) => tab.id)
  if (stands || strip.length || front || panes.length === 1) {
    if (one.activeTabId !== null && !front) one.activeTabId = next(strip)
    return { frame, focusedId }
  }
  const rest = withoutPane(frame, id)
  const now = paneInUse(rest, focusedId === id ? (panes[at - 1]?.id ?? '') : focusedId).id
  for (const tab of held) tab.paneId = now
  return { frame: rest, focusedId: now }
}
export function settledAll(
  desk: Desk,
  tabs: readonly HeldTab[],
  next: (strip: readonly string[]) => string | null,
): Desk {
  return panesIn(desk.frame).reduce((now, { id }) => settled(now, id, tabs, next), desk)
}
export function splitsIn(frame: Frame): Split[] {
  return frame.kind === 'pane' ? [] : [frame, ...frame.parts.flatMap((one) => splitsIn(one.frame))]
}
export function nextPane(frame: Frame, id: string): Pane | null {
  const panes = panesIn(frame)
  const at = panes.findIndex((one) => one.id === id)
  if (at < 0) return panes[0] ?? null
  return panes[(at + 1) % panes.length] ?? null
}
export const dividerAt = (split: Split, at: number): number => shareOf(split.parts.slice(0, at + 1))
export function dividerReach(split: Split, at: number, room: number): [number, number] {
  const from = dividerAt(split, at - 1)
  const to = dividerAt(split, at + 1)
  const [before = 0, after = 0] = split.parts.slice(at, at + 2).map(({ frame }) => {
    const least = placesIn(frame).reduce((low, one) => Math.min(low, one[LENGTH[split.along]]), 1)
    return DRAGS_TO / room / least
  })
  const both = before + after
  if (to - from > both) return [from + before, to - after]
  const middle = from + ((to - from) * before) / both
  return [middle, middle]
}
export function moveDivider(split: Split, at: number, to: number, room: number) {
  const [before, after] = split.parts.slice(at, at + 2)
  if (!before || !after) return
  const [low, high] = dividerReach(split, at, room)
  const both = before.share + after.share
  before.share = Math.min(high, Math.max(low, to)) - dividerAt(split, at - 1)
  after.share = both - before.share
}
export type Toward = 'left' | 'right' | 'up' | 'down'
export interface Room {
  width: number
  height: number
}
interface Place extends Room {
  pane: Pane
  x: number
  y: number
}
export function placesIn(frame: Frame, { width, height }: Room = { width: 1, height: 1 }, x = 0, y = 0): Place[] {
  if (frame.kind === 'pane') return [{ pane: frame, x, y, width, height }]
  return frame.parts.flatMap(({ share, frame: one }, at) => {
    const from = dividerAt(frame, at - 1)
    return frame.along === 'row'
      ? placesIn(one, { width: width * share, height }, x + width * from, y)
      : placesIn(one, { width, height: height * share }, x, y + height * from)
  })
}
function overlap(from: number, length: number, otherFrom: number, otherLength: number): number {
  return Math.min(from + length, otherFrom + otherLength) - Math.max(from, otherFrom)
}
export function paneToward(frame: Frame, id: string, toward: Toward): Pane | null {
  const places = placesIn(frame)
  const here = places.find((one) => one.pane.id === id)
  if (!here) return null
  const EDGE = 1e-6
  const across = toward === 'left' || toward === 'right'
  const middle = across ? here.y + here.height / 2 : here.x + here.width / 2
  let best: { place: Place; off: number } | null = null
  for (const one of places) {
    if (one === here) continue
    const beside = {
      left: Math.abs(one.x + one.width - here.x) < EDGE,
      right: Math.abs(here.x + here.width - one.x) < EDGE,
      up: Math.abs(one.y + one.height - here.y) < EDGE,
      down: Math.abs(here.y + here.height - one.y) < EDGE,
    }[toward]
    const shared = across
      ? overlap(one.y, one.height, here.y, here.height)
      : overlap(one.x, one.width, here.x, here.width)
    if (!beside || shared <= EDGE) continue
    const centre = across ? one.y + one.height / 2 : one.x + one.width / 2
    const off = Math.abs(centre - middle)
    if (!best || off < best.off) best = { place: one, off }
  }
  return best?.place.pane ?? null
}
export function topRow(frame: Frame): Frame {
  if (frame.kind === 'pane') return frame
  const [first] = frame.parts
  return frame.along === 'column' && first ? topRow(first.frame) : eachPart(frame, topRow)
}
export const tracks = (split: Split): string =>
  split.parts.map((one) => `minmax(0, ${one.share.toFixed(5)}fr)`).join(' var(--card-gap) ')
