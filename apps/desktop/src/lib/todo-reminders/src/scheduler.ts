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
  private system = false
  private mark: number | null = null
  private pending: (() => void) | null = null
  private alarm: (() => void) | null = null
  constructor(private readonly host: Host) {}
  changed(): void {
    this.pending ??= this.host.later(() => {
      this.pending = null
      void this.pass()
    }, QUIET)
  }
  stop(): void {
    this.pending?.()
    this.alarm?.()
    this.pending = this.alarm = null
  }
  readonly pass = oneAtATime(() => this.run())
  private async run(): Promise<void> {
    const held = this.host.todos()
    if (held === null) return
    const now = this.host.now()
    const { coming, due, late, set } = laidOut(held, now, this.host.before(), this.host.set(), this.mark ?? now)
    for (const one of late) if (!this.rangBySystem(one, now)) this.host.show(one)
    this.mark = now
    this.host.keep(set)
    const wanted = [...due, ...coming]
    if (!this.handed || !samePlan(this.handed, wanted)) {
      this.handed = wanted
      this.system = await this.host.hand(wanted).catch(() => {
        this.handed = null
        return false
      })
    }
    this.alarm?.()
    const next = this.system ? undefined : coming[0]
    this.alarm = next ? this.host.later(() => void this.pass(), Math.min(next.at - this.host.now(), HORIZON)) : null
  }
  private rangBySystem({ key }: Reminder, now: number): boolean {
    return this.system && this.handed?.some((one) => one.key === key && one.at <= now) === true
  }
}
