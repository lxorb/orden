import { isRecord, isString, Kept, UNLESS_EMPTY } from '../../platform/src/api'

export const ROOTS_MOVED = 'orden:roots-moved'
export interface RootMoved {
  from: string
  to: string
}
const isMove = (one: unknown): one is RootMoved => isRecord(one) && isString(one.from) && isString(one.to)
const movesIn = (saved: unknown): readonly RootMoved[] => (Array.isArray(saved) ? saved.filter(isMove) : [])
const kept = new Kept(ROOTS_MOVED, movesIn, undefined, 0, UNLESS_EMPTY)
export function rootsMoved(): readonly RootMoved[] {
  kept.reread()
  return kept.now
}
export function forgetRootsMoved(): void {
  kept.change(() => [])
}
export function noteRootsMoved(moves: readonly RootMoved[]): void {
  if (!moves.length) return
  kept.change((all) => [...all.filter((one) => !moves.some((move) => move.from === one.from)), ...moves])
}
