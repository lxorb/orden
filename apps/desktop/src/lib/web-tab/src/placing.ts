import type { NotArrived } from './heard'

export const OUT_OF_THE_WAY = 20_000
export interface Rect {
  x: number
  y: number
  width: number
  height: number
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
  frame: Frame | null
  corner?: Foot
}
export interface Room extends Over {
  pane: Rect
}
export type Layering = 'cut' | 'hollows'
export interface Standing {
  room: Room | null
  blank: boolean
  onScreen: boolean
  lent: boolean
  still: boolean
  dozing: boolean
  grounded: boolean
  layering: Layering
}
export interface Placement {
  pane: Rect
  visible: boolean
  away: boolean
  frame: Frame | null
  cut: Cut | null
  corner?: Foot
}
export type Watch = 'none' | 'half' | 'sharp'
export const NOTHING: Over = { cut: null, shaded: null, frame: null }
export function awayFrom(pane: Rect): Placement {
  const away = { ...pane, x: -OUT_OF_THE_WAY, y: -OUT_OF_THE_WAY }
  return { pane: away, visible: true, away: true, frame: null, cut: ALL }
}
export function placementOf(page: Standing): Placement | null {
  const { room, onScreen } = page
  if (!room || page.blank) return null
  const { pane, frame, corner } = room
  const lies = page.grounded && !room.shaded?.all
  const cut = !onScreen ? null : page.still ? ALL : lies ? room.shaded : room.cut
  const seen = page.lent || (onScreen && !(page.dozing && cut?.all))
  if (!seen) return { pane, visible: false, away: false, frame: null, cut }
  if (!onScreen || (cut?.all && page.layering === 'hollows')) return awayFrom(pane)
  return { pane, visible: true, away: false, frame, cut, ...(corner && { corner }) }
}
export function watchOf({ room, onScreen, still }: Pick<Standing, 'room' | 'onScreen' | 'still'>): Watch {
  if (!onScreen || still || !room?.shaded) return 'none'
  return room.shaded.all ? 'half' : 'sharp'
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
