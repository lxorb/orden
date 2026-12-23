import { oneAtATime } from '../../platform/src/api'
import { laidOut, type Moments, type Reminder, samePlan, type Todo } from '../../tasks-model/src/api'

export const QUIET = 400
const HORIZON = 21 * 86_400_000
export interface Host {
  todos(): readonly Todo[] | null
  before(): number
  now(): number
  set(): Moments
  keep(set: Moments): void
  hand(plan: readonly Reminder[]): Promise<boolean>
  show(one: Reminder): void
  later(run: () => void, ms: number): () => void
}
export class Scheduler {
  private handed: readonly Reminder[] | null = null
  private pending: (() => void) | null = null
  private system = false
  private readonly waiting = new Map<string, () => void>()
  private readonly rung = new Set<string>()
  constructor(private readonly host: Host) {}
  changed(): void {
    this.pending ??= this.host.later(() => {
      this.pending = null
      void this.pass()
    }, QUIET)
  }
  stop(): void {
    this.pending?.()
    this.pending = null
    for (const stop of this.waiting.values()) stop()
    this.waiting.clear()
  }
  readonly pass = oneAtATime(() => this.run())
  private async run(): Promise<void> {
    const held = this.host.todos()
    if (held === null) return
    const now = this.host.now()
    const { coming, due, late, set } = laidOut(held, now, this.host.before(), this.host.set())
    const wanted = [...due, ...coming]
    if (!this.handed || !samePlan(this.handed, wanted)) {
      this.handed = wanted
      this.system = await this.host.hand(wanted).catch(() => {
        this.handed = null
        return false
      })
    }
    this.host.keep(set)
    const owed = due.filter((one) => late.includes(one) || this.waiting.has(one.key))
    this.ring([...owed, ...(this.system ? [] : coming)].filter((one) => !this.rung.has(one.id)))
  }
  private ring(plan: readonly Reminder[]): void {
    const now = this.host.now()
    for (const stop of this.waiting.values()) stop()
    this.waiting.clear()
    for (const one of plan) {
      const wait = one.at - now
      if (wait > HORIZON) continue
      const stop = this.host.later(
        () => {
          this.waiting.delete(one.key)
          this.rung.add(one.id)
          this.host.show(one)
        },
        Math.max(wait, 0),
      )
      this.waiting.set(one.key, stop)
    }
  }
}
