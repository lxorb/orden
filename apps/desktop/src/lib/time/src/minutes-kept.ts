import { dayNumber } from '@orden/bases/dates'
import { dayOf } from '../../platform/src/api'
import { daysAfter } from './days'
import type { Minute } from './minutes'

const MOST = 16
const NEAR_DAYS = 7
const keyOf = (from: number, to: number): string => `${String(from)}-${String(to)}`
export function besideOf(from: number, to: number): [number, number][] {
  const days = dayNumber(dayOf(to)) - dayNumber(dayOf(from))
  if (days < 1 || days > NEAR_DAYS || daysAfter(from, days) !== to) return []
  return [
    [daysAfter(from, -days), from],
    [to, daysAfter(to, days)],
  ]
}
export class KeptMinutes {
  readonly #kept = new Map<string, Minute[]>()
  readonly #most: number
  constructor(most = MOST) {
    this.#most = most
  }
  of(from: number, to: number): Minute[] | null {
    return this.#kept.get(keyOf(from, to)) ?? null
  }
  clear(): void {
    this.#kept.clear()
  }
  put(from: number, to: number, list: Minute[]): void {
    const key = keyOf(from, to)
    this.#kept.delete(key)
    this.#kept.set(key, list)
    for (const old of this.#kept.keys()) {
      if (this.#kept.size <= this.#most) break
      this.#kept.delete(old)
    }
  }
}
