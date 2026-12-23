import { isRecord, Kept, readEach, withNewest } from '../../platform/src/api'

const KEEPS = 200
export interface Place {
  url: string
  y: number
  x: number
  trail?: string[]
  at?: number
}
function readPlace(value: unknown): Place | null {
  if (!isRecord(value)) return null
  const { url, x, y, trail, at } = value
  if (typeof url !== 'string' || typeof x !== 'number' || typeof y !== 'number') return null
  const walked = Array.isArray(trail) ? trail.filter((one): one is string => typeof one === 'string') : []
  return {
    url,
    x,
    y,
    ...(walked.length ? { trail: walked } : {}),
    ...(typeof at === 'number' ? { at } : {}),
  }
}
const places = new Kept('orden:web-places', (saved) => readEach(saved, readPlace))
export function placeOf(path: string | null): Place | null {
  return path ? (places.now[path] ?? null) : null
}
export function placeKept(path: string | null, place: Place) {
  if (path) places.change((held) => withNewest(held, path, place, KEEPS))
}
export function placesForgotten(urls: ReadonlySet<string> | null) {
  places.change((held) =>
    Object.fromEntries(
      Object.entries(held).filter(
        ([, place]) => urls !== null && !urls.has(place.url) && !(place.trail ?? []).some((one) => urls.has(one)),
      ),
    ),
  )
}
