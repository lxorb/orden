import type { Load } from '../../crate/src/api'

export const OUT_OF_THE_WAY = 20_000
const BLANK_WAITS = 3000
const COVERED_RESTS = 30_000
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
export function meets(one: Rect, other: Rect): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  )
}
export function same(one: Rect, other: Rect): boolean {
  return one.x === other.x && one.y === other.y && one.width === other.width && one.height === other.height
}
interface Hollow extends Rect {
  radius: number
  through?: boolean | undefined
}
export interface Cut {
  all: boolean
  hollows: Hollow[]
}
export const ALL: Cut = { all: true, hollows: [] }
export interface Frame {
  window: { width: number; height: number }
  area: Rect
  pane: Rect
}
export type Foot = readonly [left: number, right: number]
export interface Over {
  cut: Cut | null
  shaded: Cut | null
  dimmed: boolean
  frame: Frame | null
  corner?: Foot
}
export interface Room extends Over {
  pane: Rect
}
export type Layering = 'cut' | 'hollows'
export interface Placement {
  pane: Rect
  visible: boolean
  takes: boolean
  away: boolean
  frame: Frame | null
  cut: Cut | null
  corner?: Foot
}
export interface Place {
  stand: 'out' | 'coming' | 'in'
  light: 'none' | 'opening' | 'dark' | 'waking' | 'lit'
  veil: 'no' | 'asked' | 'stands' | 'dozes'
  lent: boolean
  forgotten: boolean
  room: Room | null
  sent: Placement | null
  landed: Placement | null
}
export type PlaceEvent =
  | { to: 'show'; room: Room; still: boolean }
  | { to: 'lend'; room: Room }
  | { to: 'still'; on: boolean }
  | { to: 'unlend' | 'rouse' | 'hide' | 'forget' | 'open' | 'over' | 'bare' | 'drew' | 'pictured' | 'late' | 'landed' }
  | { to: 'send'; as: Placement }
export const NOTHING: Over = { cut: null, shaded: null, dimmed: false, frame: null }
export const NOWHERE: Place = {
  stand: 'out',
  light: 'none',
  veil: 'no',
  lent: false,
  forgotten: false,
  room: null,
  sent: null,
  landed: null,
}
export const inPane = (one: Placement | null): one is Placement => one?.visible === true && !one.away
const PLAIN = {
  unlend: { lent: false },
  hide: { stand: 'out', veil: 'no' },
  forget: { forgotten: true },
  open: { light: 'opening' },
  over: { light: 'none', sent: null, landed: null },
} as const
export function placed(place: Place, event: PlaceEvent): Place {
  const { light, veil, room, sent } = place
  switch (event.to) {
    case 'show':
      return placed({ ...place, stand: 'in', forgotten: false, room: event.room }, { to: 'still', on: event.still })
    case 'still':
      if (place.stand !== 'in') return place
      if (!event.on && !room?.dimmed) return { ...place, veil: 'no' }
      return veil === 'no' ? { ...place, veil: inPane(sent) ? 'asked' : 'stands' } : place
    case 'lend':
      return { ...place, lent: true, room: room ?? event.room }
    case 'rouse':
      return place.stand === 'out' ? { ...place, stand: 'coming' } : place
    case 'bare':
      return light === 'none' ? place : { ...place, light: 'opening' }
    case 'drew':
      return light === 'opening' || light === 'waking' ? { ...place, light: 'lit' } : place
    case 'pictured':
      return veil === 'asked' ? { ...place, veil: 'stands' } : place
    case 'late':
      return light === 'lit' ? { ...place, veil: 'dozes' } : { ...place, light: 'lit' }
    case 'send':
      return { ...place, sent: event.as }
    case 'landed':
      if (light === 'opening') return { ...place, landed: sent }
      return { ...place, landed: sent, light: !sent?.visible ? 'dark' : light === 'dark' ? 'waking' : light }
    case 'unlend':
    case 'hide':
    case 'forget':
    case 'open':
    case 'over':
      return { ...place, ...PLAIN[event.to] }
  }
}
export function lateAfter({ stand, light, veil }: Place): number | null {
  if (light === 'waking') return BLANK_WAITS
  return light === 'lit' && stand === 'in' && veil === 'stands' ? COVERED_RESTS : null
}
export function awayFrom(pane: Rect): Placement {
  const away = { ...pane, x: -OUT_OF_THE_WAY, y: -OUT_OF_THE_WAY }
  return { pane: away, visible: true, takes: true, away: true, frame: null, cut: ALL }
}
interface Staged {
  place: Place
  grounded: boolean
}
const hasDrawn = ({ light }: Place): boolean => light !== 'none' && light !== 'opening'
const stays = ({ room, sent, landed }: Place): boolean =>
  !!room && [sent, landed].every((one) => inPane(one) && same(one.pane, room.pane))
const comes = (place: Place): boolean =>
  place.stand === 'in' && hasDrawn(place) && (place.veil === 'no' || place.veil === 'asked')
export function holds({ stand, sent }: Place, later: readonly Staged[]): boolean {
  if (stand === 'in' || !inPane(sent)) return false
  const over = later.map(({ place }) => place).filter(({ room }) => room && meets(room.pane, sent.pane))
  return over.some(comes) && !over.some(stays)
}
export function placementOf(
  { place, grounded }: Staged,
  later: readonly Staged[],
  layering: Layering,
): Placement | null {
  const { room, stand, light, veil, sent } = place
  if (!room || (!hasDrawn(place) && !sent)) return null
  if (sent && holds(place, later)) return { ...sent, takes: false }
  const { pane, frame, corner } = room
  const here = stand === 'in'
  const covered = veil === 'stands' || veil === 'dozes'
  const cut = !here ? null : covered ? ALL : grounded ? room.shaded : room.cut
  const seen = place.lent || stand === 'coming' || (here && veil !== 'dozes')
  if (!seen) return { pane, visible: false, takes: true, away: false, frame: null, cut }
  if (!here || light !== 'lit' || (covered && layering === 'hollows')) return awayFrom(pane)
  return { pane, visible: true, takes: true, away: false, frame, cut, ...(corner && { corner }) }
}
export type Watch = 'none' | 'first' | 'half' | 'sharp'
export function watchOf({ room, stand, light, veil }: Place, still: boolean): Watch {
  if (light === 'waking') return 'first'
  if (stand !== 'in' || still) return 'none'
  return veil !== 'no' ? 'half' : room?.shaded ? 'sharp' : 'none'
}
export type Lost = Extract<Load, { at: 'failed' | 'crashed' }>
interface Up {
  load: Load
  going: string | null
}
export type Life =
  | { at: 'none' }
  | ({ at: 'opening'; url: string | null } & Up)
  | ({ at: 'live'; store: string | null; frozen: boolean } & Up)
  | { at: 'over'; load: Lost }
export type LifeEvent =
  | { to: 'open'; url: string | null }
  | { to: 'opened'; store: string | null }
  | { to: 'failed' | 'close' | 'again' }
  | { to: 'over'; load: Lost }
  | { to: 'go'; url: string }
  | { to: 'load'; load: Load }
  | { to: 'frozen'; on: boolean }
export const NONE: Life = { at: 'none' }
export function next(life: Life, event: LifeEvent): Life {
  const up = life.at === 'opening' || life.at === 'live' ? life : null
  switch (event.to) {
    case 'open':
      return up ?? { at: 'opening', url: event.url, load: { at: 'waiting' }, going: null }
    case 'opened': {
      if (life.at !== 'opening') return life
      const { load, going } = life
      return { at: 'live', store: event.store, frozen: false, load, going }
    }
    case 'failed':
      if (life.at !== 'opening' && life.at !== 'none') return life
      if (life.at === 'opening' && life.going !== null) return NONE
      return { at: 'over', load: { at: 'failed', url: '', why: 'other' } }
    case 'over':
      if (life.at === 'opening' && life.going !== null) return NONE
      return up ? { at: 'over', load: event.load } : life
    case 'close':
      return up ? NONE : life
    case 'again':
      return life.at === 'over' ? NONE : life
    case 'go':
      if (life.at === 'opening') return { ...life, going: event.url === life.url ? null : event.url }
      return up ? { ...up, going: null } : NONE
    case 'load':
      return up ? { ...up, load: event.load } : life
    case 'frozen':
      return life.at === 'live' ? { ...life, frozen: event.on } : life
  }
}
