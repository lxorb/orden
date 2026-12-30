import type { Camera } from '../../camera/src/api'

interface Laid {
  y: number
  height: number
}
export interface Sight {
  from: number
  to: number
}
const SCREENS = 1.5
const AHEAD = 8
export const holds = ({ from, to }: Sight, at: number): boolean => at >= from && at < to
export function widened(rough: Sight, sight: Sight, count: number, ahead = AHEAD): Sight {
  const apart = rough.from > sight.to || rough.to < sight.from
  const { from, to } = apart ? sight : rough
  const next = {
    from: Math.max(0, sight.from - ahead, Math.min(from - 1, sight.from)),
    to: Math.min(count, sight.to + ahead, Math.max(to + 1, sight.to)),
  }
  return next.from === rough.from && next.to === rough.to ? rough : next
}
export function inSight(pages: readonly Laid[], camera: Camera, height: number): Sight {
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
