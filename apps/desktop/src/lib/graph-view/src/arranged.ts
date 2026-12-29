import type { Left } from '../../graph-drawing/src/api'

export interface Arranged extends Left {
  by: string
  shape: number
}
export const spaces = new Map<string, Arranged>()
