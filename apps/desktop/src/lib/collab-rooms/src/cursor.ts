import { longAgo, type Passed, sinceNow, whenQuiet } from '../../platform/src/api'

const A_MINUTE = 60_000
type Place = () => Record<string, unknown> | null
export class OwnCursor {
  private last: { field: string; place: Place } | null = null
  private beat: number | null = null
  constructor(readonly say: (field: string, value: () => unknown) => void) {}
  moved(field: string, place: Place) {
    this.last = { field, place }
    if (this.beat !== null) this.tell()
  }
  working(beat: number | null) {
    if (beat === this.beat) return
    this.beat = beat
    this.tell()
  }
  private tell() {
    if (!this.last) return
    const { field, place } = this.last
    this.say(field, () => {
      const at = this.beat === null ? null : place()
      return at && { ...at, beat: this.beat }
    })
  }
}
export class TheirCursors {
  private heard = new Map<number, { value: string; still: Passed }>()
  private first = 0
  private readonly gone = whenQuiet(
    () => this.show(),
    () => this.first,
  )
  constructor(private readonly show: () => void) {}
  moving<T extends { id: number; said: Record<string, unknown> }>(here: readonly T[], field: string): T[] {
    const had = this.heard
    this.heard = new Map()
    this.first = Number.POSITIVE_INFINITY
    const moving = here.filter(({ id, said }) => {
      const value = JSON.stringify(said[field] ?? null)
      const was = had.get(id)
      const still = was?.value === value ? was.still : was ? sinceNow() : longAgo
      this.heard.set(id, { value, still })
      if (!said[field] || still() >= A_MINUTE) return false
      this.first = Math.min(this.first, A_MINUTE - still())
      return true
    })
    if (moving.length) this.gone()
    else this.gone.cancel()
    return moving
  }
}
