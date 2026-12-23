import { isBoolean, isNumber, isRecord } from '../../platform/src/api'
import { MINUTE } from './days'

export const SAMPLE_EVERY = 5000
export const KEEP_MINUTES = 90 * 24 * 60 * MINUTE
type Fold<T> = (was: T | null, now: T | null, samples: number) => T | null
type Reading<T> = readonly [read: (value: unknown) => T | null, fold: Fold<T>]
const flag = (value: unknown): boolean | null => (isBoolean(value) ? value : null)
const count = (value: unknown): number | null => (isNumber(value) && value >= 0 ? value : null)
const share = (value: unknown): number | null => (isNumber(value) ? Math.min(1, Math.max(0, value)) : null)
const network = (value: unknown) => (['wifi', 'wired', 'cellular'] as const).find((kind) => kind === value) ?? null
const last = <T>(was: T | null, now: T | null): T | null => now ?? was
const once =
  (said: boolean): Fold<boolean> =>
  (was, now) =>
    was === said || now === said ? said : (now ?? was)
const mean: Fold<number> = (was, now, samples) =>
  was === null || now === null ? (now ?? was) : was + (now - was) / samples
const reading = <T>(...one: Reading<T>): Reading<T> => one
const READINGS = {
  lid: reading(flag, once(false)),
  locked: reading(flag, once(true)),
  cpu: reading(share, mean),
  memory: reading(share, last),
  battery: reading(share, last),
  charging: reading(flag, last),
  ac: reading(flag, last),
  screen: reading(flag, once(false)),
  online: reading(flag, once(false)),
  network: reading(network, last),
  boot: reading(count, last),
}
type Key = keyof typeof READINGS
type Kept = { [K in Key]: ReturnType<(typeof READINGS)[K][0]> }
export type Readings = Partial<Kept> & Pick<Kept, 'lid' | 'locked'>
const KEYS = Object.keys(READINGS) as Key[]
function each(of: <T>(key: Key, one: Reading<T>) => T | null): Kept {
  const out: Partial<Record<Key, unknown>> = {}
  for (const key of KEYS) out[key] = of(key, READINGS[key] as Reading<unknown>)
  return out as Kept
}
export const readingsIn = (held: Readonly<Record<string, unknown>>): Kept => each((key, [read]) => read(held[key]))
export interface Sample extends Readings {
  at: number
  idleMs: number | null
}
export interface Minute extends Readings {
  at: number
  active: number
  samples: number
}
const minuteOf = (at: number): number => Math.floor(at / MINUTE) * MINUTE
const LONGEST_GAP = 75_000
function folded(minute: Minute, sample: Sample): Minute {
  const samples = minute.samples + 1
  const kept = each((key, [read, fold]) => fold(read(minute[key]), read(sample[key]), samples))
  return { at: minute.at, active: minute.active, samples, ...kept }
}
export class MinuteFold {
  private current: Minute | null = null
  private last: number | null = null
  add(sample: Sample): Minute[] {
    const closed: Minute[] = []
    const into = (at: number): Minute => {
      if (this.current?.at === at) return this.current
      if (this.current) closed.push(this.current)
      this.current = { at, active: 0, samples: 0, ...readingsIn({}) }
      return this.current
    }
    const since = this.last === null ? Infinity : sample.at - this.last
    this.last = sample.at
    const gap = since > 0 && since <= LONGEST_GAP ? since : null
    const busy = sample.idleMs !== null && sample.idleMs < (gap ?? SAMPLE_EVERY) && sample.locked !== true
    if (busy && gap === null) {
      const minute = into(minuteOf(sample.at))
      minute.active = Math.min(60, minute.active + SAMPLE_EVERY / 1000)
    }
    for (let start = minuteOf(sample.at - (gap ?? 0)); busy && gap !== null && start < sample.at; start += MINUTE) {
      if (this.current && start < this.current.at) continue
      const minute = into(start)
      const seconds = (Math.min(start + MINUTE, sample.at) - Math.max(start, sample.at - gap)) / 1000
      minute.active = Math.min(60, minute.active + seconds)
    }
    const here = minuteOf(sample.at)
    if (!this.current || this.current.at <= here) this.current = folded(into(here), sample)
    return closed
  }
  flush(): Minute | null {
    const was = this.current
    this.current = null
    this.last = null
    return was
  }
}
export function minuteValue(one: unknown): Minute | null {
  if (!isRecord(one) || !isNumber(one.at)) return null
  const { at, active, samples } = one
  return {
    at,
    active: isNumber(active) ? Math.min(60, Math.max(0, active)) : 0,
    samples: isNumber(samples) ? samples : 0,
    ...readingsIn(one),
  }
}
