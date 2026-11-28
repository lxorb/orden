export interface Camera {
  x: number
  y: number
  scale: number
  width: number
  height: number
}
const WIDTH = 1200
const HEIGHT = 800
const FARTHEST = 1e7
const SMALLEST = 0.01
const LARGEST = 64
const NARROWEST = 100
const WIDEST = 8000
function within(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high
}
export function cameraOf(value: unknown): Camera | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const held = value as Record<string, unknown>
  if (!within(held.x, -FARTHEST, FARTHEST) || !within(held.y, -FARTHEST, FARTHEST)) return null
  if (!within(held.scale, SMALLEST, LARGEST)) return null
  const width = held.width === undefined ? WIDTH : held.width
  const height = held.height === undefined ? HEIGHT : held.height
  if (!within(width, NARROWEST, WIDEST) || !within(height, NARROWEST, WIDEST)) return null
  return { x: held.x, y: held.y, scale: held.scale, width: Math.round(width), height: Math.round(height) }
}
export function cameraIn(said: string | undefined): Camera | null {
  if (!said) return null
  const [x, y, scale, width, height] = said.split(',').map(Number)
  return cameraOf({
    x,
    y,
    scale,
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
  })
}
