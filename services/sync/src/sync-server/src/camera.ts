import { isObject } from './body'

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
  if (!isObject(value)) return null
  const { x, y, scale, width = WIDTH, height = HEIGHT } = value
  if (!within(x, -FARTHEST, FARTHEST) || !within(y, -FARTHEST, FARTHEST)) return null
  if (!within(scale, SMALLEST, LARGEST)) return null
  if (!within(width, NARROWEST, WIDEST) || !within(height, NARROWEST, WIDEST)) return null
  return { x, y, scale, width: Math.round(width), height: Math.round(height) }
}
export function cameraIn(said: string | undefined): Camera | null {
  if (!said) return null
  const [x, y, scale, width, height] = said.split(',').map(Number)
  return cameraOf({ x, y, scale, width, height })
}
