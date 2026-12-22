import { untrack } from 'svelte'
import { isNumber, Kept, recordOf } from '../../platform/src/api'

export const MOST_SEEN = 2000
const newest = (at: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(at)
      .sort((one, other) => other[1] - one[1])
      .slice(0, MOST_SEEN),
  )
class Seen {
  private readonly kept = new Kept('orden:auto-tidy-seen', (saved) => recordOf(saved, isNumber))
  private get at(): Record<string, number> {
    return untrack(() => this.kept.value)
  }
  of(path: string): number | undefined {
    return this.at[path]
  }
  stamp(paths: Iterable<string>, now: number) {
    const fresh = [...paths].filter((path) => this.of(path) !== now)
    if (!fresh.length) return
    this.kept.change((at) => newest({ ...at, ...Object.fromEntries(fresh.map((path) => [path, now])) }))
  }
  forget(paths: Iterable<string>) {
    const gone = [...paths].filter((path) => path in this.at)
    if (!gone.length) return
    this.kept.change((at) => Object.fromEntries(Object.entries(at).filter(([path]) => !gone.includes(path))))
  }
  clear() {
    this.kept.change(() => ({}))
  }
  get size(): number {
    return Object.keys(this.at).length
  }
}
export const seen = new Seen()
