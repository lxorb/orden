import { untrack } from 'svelte'
import { afterQuiet, forget, isNumber, Kept, recordOf, stored, stringList, without } from '../../platform/src/api'

const USED_KEY = 'orden:palette-used'
const NOTE = 'note:'
const DAY = 24 * 60 * 60 * 1000
export const HALF_LIFE = 7 * DAY
const MOST = 400
const SETTLING = 3000
export type Use = [weight: number, at: number]
type Uses = Record<string, Use>
export function worth([weight, at]: Use, now: number): number {
  return weight * 0.5 ** (Math.max(0, now - at) / HALF_LIFE)
}
export function used(before: Use | undefined, now: number): Use {
  return [Math.round(((before ? worth(before, now) : 0) + 1) * 1000) / 1000, now]
}
export function trimmed(uses: Uses, now: number, most = MOST): Uses {
  const all = Object.entries(uses)
  if (all.length <= most) return uses
  return Object.fromEntries(all.sort(([, a], [, b]) => worth(b, now) - worth(a, now)).slice(0, most))
}
const isUse = (one: unknown): one is Use =>
  Array.isArray(one) && one.length === 2 && one.every(isNumber) && Number(one[0]) > 0
export const usesFrom = (value: unknown): Uses => recordOf(value, isUse)
function opened(): Kept<Uses> {
  const kept = new Kept('orden:palette-picks', usesFrom)
  const now = Date.now()
  const before = (stringList(stored(USED_KEY)) ?? []).map((id, at): [string, Use] => [
    `command:${id}`,
    [1, now - at * 60_000],
  ])
  if (before.length) kept.change((uses) => ({ ...Object.fromEntries(before), ...uses }))
  forget(USED_KEY)
  return kept
}
class Frecency {
  private kept: Kept<Uses> | null = null
  private waiting: [string, number][] = []
  private readonly settle = afterQuiet(() => this.counted(), SETTLING)
  private counted(): Uses {
    return untrack(() => {
      this.kept ??= opened()
      const waiting = this.waiting
      this.waiting = []
      const last = waiting.at(-1)
      if (last) {
        this.kept.change((held) => {
          const uses = { ...held }
          for (const [key, at] of waiting) uses[key] = used(uses[key], at)
          return trimmed(uses, last[1])
        })
      }
      return this.kept.value
    })
  }
  use(key: string, now = Date.now()) {
    this.waiting.push([key, now])
    this.settle()
  }
  worth(key: string, now = Date.now()): number {
    const use = this.counted()[key]
    return use ? worth(use, now) : 0
  }
  last(key: string): number | null {
    return this.counted()[key]?.[1] ?? null
  }
  latest(prefix: string, count: number): string[] {
    return Object.entries(this.counted())
      .filter(([key]) => key.startsWith(prefix))
      .sort(([, a], [, b]) => b[1] - a[1])
      .slice(0, count)
      .map(([key]) => key)
  }
  forget(key: string) {
    if (key in this.counted()) this.kept?.change((uses) => without(uses, key))
  }
  keepNotes(stays: (path: string) => boolean) {
    for (const key of Object.keys(this.counted())) {
      if (key.startsWith(NOTE) && !stays(key.slice(NOTE.length))) this.forget(key)
    }
  }
}
export const frecency = new Frecency()
