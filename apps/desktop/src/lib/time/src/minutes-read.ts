import { dayNumber } from '@orden/markdown/days'
import { dayOf } from '../../platform/src/api'
import { daysAfter } from './days'
import type { TimeDisk } from './disk'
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
export class MinutesRead {
  private readonly held = new Map<string, Minute[]>()
  constructor(
    private readonly disk: Pick<TimeDisk, 'minutes'> | null,
    private readonly most = MOST,
  ) {}
  of(from: number, to: number): Minute[] | null {
    return this.held.get(keyOf(from, to)) ?? null
  }
  async read(from: number, to: number): Promise<Minute[]> {
    const list = (await this.disk?.minutes(from, to).catch(() => [])) ?? []
    const key = keyOf(from, to)
    this.held.delete(key)
    this.held.set(key, list)
    const [oldest] = this.held.keys()
    if (this.held.size > this.most && oldest !== undefined) this.held.delete(oldest)
    return list
  }
}
