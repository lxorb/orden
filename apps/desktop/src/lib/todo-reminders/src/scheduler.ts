import type { Todo } from '../../tasks-model/src/api'
import { type Reminder, remindersOf, samePlan } from './plan'

export const QUIET = 400
const AT_MOST = 6 * 3_600_000
const HORIZON = 21 * 86_400_000
export interface Host {
  todos(): readonly Todo[] | null
  before(): number
  now(): number
  hand(plan: readonly Reminder[]): Promise<boolean>
  show(one: Reminder): void
  later(run: () => void, ms: number): () => void
}
export class Scheduler {
  private handed: readonly Reminder[] | null = null
  private pending: (() => void) | null = null
  private next: (() => void) | null = null
  private passing: Promise<void> | null = null
  private again = false
  private readonly waiting = new Map<string, { one: Reminder; stop: () => void }>()
  private readonly rung = new Set<string>()
  constructor(private readonly host: Host) {}
  changed(): void {
    this.pending?.()
    this.pending = this.host.later(() => {
      this.pending = null
      void this.pass()
    }, QUIET)
  }
  stop(): void {
    this.pending?.()
    this.next?.()
    for (const { stop } of this.waiting.values()) stop()
    this.waiting.clear()
  }
  async pass(): Promise<void> {
    if (this.passing) {
      this.again = true
      return this.passing
    }
    this.passing = this.run().finally(() => {
      this.passing = null
    })
    await this.passing
    if (this.again) {
      this.again = false
      await this.pass()
    }
  }
  private async run(): Promise<void> {
    const held = this.host.todos()
    if (held === null) return
    const now = this.host.now()
    const wanted = remindersOf(held, now, this.host.before())
    this.wake(wanted, now)
    if (this.handed && samePlan(this.handed, wanted)) return
    this.handed = wanted
    const system = await this.host.hand(wanted).catch(() => {
      if (this.handed === wanted) this.handed = null
      return false
    })
    this.ring(system ? [] : wanted)
  }
  private wake(wanted: readonly Reminder[], now: number): void {
    this.next?.()
    const first = wanted[0]
    const wait = first ? Math.min(Math.max(first.at - now + 1000, 1000), AT_MOST) : AT_MOST
    this.next = this.host.later(() => {
      this.next = null
      void this.pass()
    }, wait)
  }
  private ring(plan: readonly Reminder[]): void {
    const now = this.host.now()
    for (const { one, stop } of this.waiting.values()) {
      stop()
      if (one.at <= now) this.show(one)
    }
    this.waiting.clear()
    for (const one of plan) {
      const wait = one.at - now
      if (this.rung.has(one.id) || wait > HORIZON) continue
      const stop = this.host.later(
        () => {
          this.waiting.delete(one.id)
          this.show(one)
        },
        Math.max(wait, 0),
      )
      this.waiting.set(one.id, { one, stop })
    }
  }
  private show(one: Reminder): void {
    if (this.rung.has(one.id)) return
    this.rung.add(one.id)
    this.host.show(one)
  }
}
