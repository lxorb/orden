import type { Camera } from '../../camera/src/api'
import { isRecord, Kept, readEach, withNewest } from '../../platform/src/api'

const KEEPS = 300
export interface KeptView extends Camera {
  chose?: boolean
  height?: number
}
function readView(value: unknown): KeptView | null {
  if (!isRecord(value)) return null
  const { x, y, scale, chose, height, turn } = value
  if (typeof x !== 'number' || typeof y !== 'number' || typeof scale !== 'number') return null
  const turning = typeof turn === 'number' && Number.isFinite(turn) && turn ? { turn } : {}
  const tall = typeof height === 'number' && height > 0 ? { height } : {}
  return { x, y, scale, ...(chose === true ? { chose } : {}), ...tall, ...turning }
}
const views = new Kept('orden:canvas-views', (saved) => readEach(saved, readView))
export function viewOf(path: string | null): KeptView | null {
  return path ? (views.now[path] ?? null) : null
}
export function viewKept(path: string | null, view: KeptView) {
  if (path) views.change((held) => withNewest(held, path, view, KEEPS))
}
