import { isRecord, isString, Kept, readEach, recordOf } from '../../platform/src/api'

export const KEPT = 'orden:share-last'
export interface SharePlace {
  readonly id: string
  readonly label: string
  readonly mark?: string
  readonly children?: readonly SharePlace[]
}
export interface ShareSpace {
  readonly id: string
  readonly name: string
}
export interface LastShared {
  readonly space: string | null
  readonly places: Readonly<Record<string, string>>
}
const lastIn = (one: unknown): LastShared | null =>
  isRecord(one) ? { space: isString(one.space) ? one.space : null, places: recordOf(one.places, isString) } : null
const kept = new Kept(KEPT, (saved) => readEach(saved, lastIn))
export const lastShared = (app: string): LastShared => kept.now[app] ?? { space: null, places: {} }
export function keepShared(app: string, space: string, place: string): void {
  kept.change((all) => ({ ...all, [app]: { space, places: { ...all[app]?.places, [space]: place } } }))
}
export function spaceFor(
  spaces: readonly ShareSpace[],
  ...wanted: readonly (string | null | undefined)[]
): string | null {
  for (const one of wanted) if (one && spaces.some((space) => space.id === one)) return one
  return spaces[0]?.id ?? null
}
function* walk(places: readonly SharePlace[]): Generator<SharePlace> {
  for (const one of places) {
    yield one
    if (one.children) yield* walk(one.children)
  }
}
export function placeFor(places: readonly SharePlace[], wanted: string | null | undefined): string | null {
  for (const one of walk(places)) if (one.id === wanted) return one.id
  return places[0]?.id ?? null
}
export function pathTo(places: readonly SharePlace[], id: string | null): string[] | null {
  for (const one of places) {
    if (one.id === id) return []
    const below = one.children ? pathTo(one.children, id) : null
    if (below) return [one.id, ...below]
  }
  return null
}
export interface PlaceRow {
  readonly place: SharePlace
  readonly depth: number
  readonly open: boolean
}
export function placeRows(places: readonly SharePlace[], isOpen: (id: string) => boolean, depth = 0): PlaceRow[] {
  return places.flatMap((place) => {
    const below = place.children ?? []
    const open = below.length > 0 && isOpen(place.id)
    const row = { place, depth, open }
    return open ? [row, ...placeRows(below, isOpen, depth + 1)] : [row]
  })
}
