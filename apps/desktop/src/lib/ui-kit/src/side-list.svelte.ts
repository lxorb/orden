export const CONTENT_LEAST = 320
export const LIST_LEAST = 180
const LIST_USUAL = 240
export const GRACE = 150
interface Asked {
  readonly wanted?: number | null
  readonly kept: boolean
  readonly over: boolean
}
interface Shown {
  readonly beside: number | null
  readonly shown: boolean
}
export function sideShown(room: number, { wanted, kept, over }: Asked): Shown {
  const spare = room - CONTENT_LEAST
  if (spare < LIST_LEAST) return { beside: null, shown: over }
  return { beside: Math.min(wanted ?? LIST_USUAL, spare), shown: kept }
}
export class Room {
  private seen = $state(0)
  get width(): number {
    return this.seen
  }
  set width(now: number) {
    if (now > 0) this.seen = now
  }
}
