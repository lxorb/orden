import { isRecord, isString, Kept } from '../../platform/src/api'

export const ROOTS_MOVED = 'orden:roots-moved'
export interface RootMoved {
  from: string
  to: string
}
const isMove = (one: unknown): one is RootMoved => isRecord(one) && isString(one.from) && isString(one.to)
const kept = new Kept(ROOTS_MOVED, (said) => (Array.isArray(said) ? said.filter(isMove) : []))
export function rootsMoved(): RootMoved[] {
  kept.reread()
  return kept.now
}
export function noteRootsMoved(moves: readonly RootMoved[]): void {
  if (!moves.length) return
  kept.change((all) => [...all.filter((one) => !moves.some((move) => move.from === one.from)), ...moves])
}
