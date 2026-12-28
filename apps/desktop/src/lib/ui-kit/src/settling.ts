const FLICK = 0.5
const LEAST = 200
const MOST = 380
const STEEP = 0.72 / 0.32
export function caught(node: HTMLElement, rest?: () => void): { x: number; y: number } {
  const was = node.getBoundingClientRect()
  rest?.()
  for (const one of node.getAnimations()) one.finish()
  const now = node.getBoundingClientRect()
  return { x: was.x - now.x, y: was.y - now.y }
}
export function goesOver(offset: number, width: number, speed: number): boolean {
  if (Math.abs(speed) >= FLICK) return speed > 0
  return offset >= width / 2
}
export const asThrown = (ms: number, left: number, speed: number): number =>
  speed > 0 ? Math.min(ms, Math.max(0, Math.round((STEEP * left) / speed))) : ms
export const settleMs = (left: number, width: number, speed: number): number =>
  asThrown(Math.round(LEAST + (MOST - LEAST) * (width ? left / width : 0)), left, speed)
