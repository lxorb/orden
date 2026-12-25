import type { Canvas, InkStroke } from './canvas'

export interface Point {
  x: number
  y: number
}
export interface Hand {
  id: number
  name: string
  colour: string
  at: Point
  stroke: InkStroke | null
}
export interface Reachable {
  undo: boolean
  redo: boolean
}
export type Pushed = 'step' | 'more' | 'aside'
export interface SharedPlane {
  push: (before: Canvas, after: Canvas, how?: Pushed) => void
  undo: () => boolean
  redo: () => boolean
  hand: (at: Point | null, drawing: InkStroke | null) => void
}
export interface PlaneSurface {
  readonly canvas: Canvas
  shared: SharedPlane | null
  follow: () => unknown
  arrived: (canvas: Canvas) => void
  handsAre: (hands: readonly Hand[]) => void
  historyIs: (reachable: Reachable) => void
}
