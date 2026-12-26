import type { NotArrived } from './heard'

export const OUT_OF_THE_WAY = 20_000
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
interface Hollow extends Rect {
  radius: number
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
export type Stand = 'out' | 'coming' | 'leaving' | 'in'
export type Light = 'dark' | 'waking' | 'lit'
export type Veil = 'no' | 'asked' | 'stands'
export type Hold = 'none' | 'waits' | 'moves'
export interface Standing {
  room: Room | null
  blank: boolean
  stand: Stand
  light: Light
  lent: boolean
  hold: Hold
  veil: Veil
  dozing: boolean
  grounded: boolean
  layering: Layering
}
export interface Placement {
  pane: Rect
  visible: boolean
  takes: boolean
  away: boolean
  frame: Frame | null
  cut: Cut | null
  corner?: Foot
}
export type Watch = 'none' | 'first' | 'half' | 'sharp'
export const NOTHING: Over = { cut: null, shaded: null, dimmed: false, frame: null }
export function awayFrom(pane: Rect): Placement {
  const away = { ...pane, x: -OUT_OF_THE_WAY, y: -OUT_OF_THE_WAY }
  return { pane: away, visible: true, takes: true, away: true, frame: null, cut: ALL }
}
export function placementOf(page: Standing, sent: Placement | null): Placement | null {
  const { room, stand } = page
  if (!room || page.blank) return null
  if (stand === 'leaving') return sent?.visible && !sent.away ? { ...sent, takes: false } : null
  const { pane, frame, corner } = room
  const here = stand === 'in'
  const covered = page.veil === 'stands' || page.hold === 'moves' || (page.hold === 'waits' && page.veil !== 'asked')
  const cut = !here ? null : covered ? ALL : page.grounded ? room.shaded : room.cut
  const seen = page.lent || stand === 'coming' || (here && !(page.dozing && cut?.all))
  if (!seen) return { pane, visible: false, takes: true, away: false, frame: null, cut }
  if (!here || page.light !== 'lit' || (cut?.all && page.layering === 'hollows')) return awayFrom(pane)
  return { pane, visible: true, takes: true, away: false, frame, cut, ...(corner && { corner }) }
}
export function veilOver(veil: Veil, covered: boolean, seen: boolean): Veil {
  if (!covered) return 'no'
  if (veil !== 'no') return veil
  return seen ? 'asked' : 'stands'
}
export function lightOf(light: Light, { visible }: Placement): Light {
  return !visible ? 'dark' : light === 'dark' ? 'waking' : light
}
type Watched = Pick<Standing, 'room' | 'stand' | 'light' | 'hold' | 'veil'>
export function watchOf({ room, stand, light, hold, veil }: Watched): Watch {
  if (light === 'waking') return 'first'
  if (stand !== 'in' || hold !== 'none') return 'none'
  return veil !== 'no' ? 'half' : room?.shaded ? 'sharp' : 'none'
}
interface Up {
  loading: boolean
  painted: boolean
  going: string | null
}
export type Life =
  | { at: 'none'; again: boolean }
  | ({ at: 'opening'; again: boolean; url: string | null } & Up)
  | ({ at: 'live'; store: string | null; frozen: boolean } & Up)
  | { at: 'refused' }
  | { at: 'over'; failure: NotArrived | null }
export type LifeEvent =
  | { to: 'open'; url: string | null }
  | { to: 'opened'; store: string | null }
  | { to: 'failed' | 'close' | 'again' | 'painted' }
  | { to: 'over'; failure: NotArrived | null }
  | { to: 'go'; url: string }
  | { to: 'loading' | 'frozen'; on: boolean }
export const NONE: Life = { at: 'none', again: false }
export function next(life: Life, event: LifeEvent): Life {
  const up = life.at === 'opening' || life.at === 'live' ? life : null
  switch (event.to) {
    case 'open': {
      const again = life.at === 'none' && life.again
      return up ?? { at: 'opening', again, url: event.url, loading: false, painted: false, going: null }
    }
    case 'opened': {
      if (life.at !== 'opening') return life
      const { loading, painted, going } = life
      return { at: 'live', store: event.store, frozen: false, loading, painted, going }
    }
    case 'failed':
      if (life.at !== 'opening' && life.at !== 'none') return life
      if (life.at === 'opening' && life.going !== null) return NONE
      return life.again ? { at: 'over', failure: null } : { at: 'refused' }
    case 'over':
      if (life.at === 'opening' && life.going !== null) return NONE
      return up ? { at: 'over', failure: event.failure } : life
    case 'close':
      return up ? NONE : life
    case 'again':
      return life.at === 'over' ? { at: 'none', again: true } : life
    case 'go':
      if (life.at === 'opening') return { ...life, going: event.url === life.url ? null : event.url }
      return up ? { ...up, going: null } : NONE
    case 'painted':
      return up ? { ...up, painted: true } : life
    case 'loading':
      return up ? { ...up, loading: event.on } : life
    case 'frozen':
      return life.at === 'live' ? { ...life, frozen: event.on } : life
  }
}
