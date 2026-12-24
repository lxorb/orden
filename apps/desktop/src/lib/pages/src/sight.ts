import type { Camera } from '../../camera/src/api'

interface Laid {
  y: number
  height: number
}
const SCREENS = 1.5
export function inSight(pages: readonly Laid[], camera: Camera, height: number): { from: number; to: number } {
  const reach = (height * SCREENS) / camera.scale
  const top = camera.y - reach
  const bottom = camera.y + reach
  let from = pages.length
  let to = 0
  for (const [at, page] of pages.entries()) {
    if (page.y + page.height < top || page.y > bottom) continue
    from = Math.min(from, at)
    to = at + 1
  }
  return from < to ? { from, to } : { from: 0, to: 0 }
}
