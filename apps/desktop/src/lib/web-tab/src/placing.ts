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
