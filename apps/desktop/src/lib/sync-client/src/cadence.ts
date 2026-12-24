import { inFront, pollDelay } from '../../platform/src/api'

export const NUDGE = 2_000
export const FALLBACK = 30_000
const HIDDEN_FALLBACK = 5 * 60_000
export const ONLINE_POLL = 5_000
const RETRY_FIRST = 2_000
const RETRY_MOST = 30_000
const RETRY_SPREAD = 0.3
function retryIn(at: Moment, spread: number): number {
  const again = Math.max(0, at.failed - 1)
  const longest = at.hidden && !at.waiting ? pollDelay(again, true) : Math.min(RETRY_FIRST * 2 ** again, RETRY_MOST)
  return Math.round(longest * (1 - RETRY_SPREAD * spread))
}
export interface Moment {
  waiting: boolean
  local: boolean
  hubOpen: boolean
  hidden: boolean
  online: boolean
  quiet: number
  failed: number
  vain: number
}
export function nextPassIn(at: Moment, spread = Math.random()): number {
  const usual = usualIn(at, spread)
  return at.waiting && at.online ? Math.min(NUDGE * 2 ** Math.max(0, at.vain - 1), usual) : usual
}
function usualIn(at: Moment, spread: number): number {
  if (!at.online || at.failed) return retryIn(at, spread)
  if (at.local) return HIDDEN_FALLBACK
  if (at.hubOpen) return at.hidden ? HIDDEN_FALLBACK : FALLBACK
  return at.hidden ? pollDelay(at.quiet, true) : ONLINE_POLL
}
export interface Passing {
  run(): Promise<void>
  owed(): boolean
  fire(): void
  next(): number | null
  unsent(): boolean
}
export class Cadence {
  running: Promise<void> | null = null
  private again = false
  private nudged = false
  private timer: (() => void) | undefined
  constructor(private readonly how: Passing) {}
  go(): void {
    this.drop()
    if (this.running) {
      this.again = true
      return
    }
    this.running = this.how.run().finally(() => {
      this.running = null
      const again = this.again && this.how.owed()
      this.again = false
      const next = again ? null : this.how.next()
      if (again) this.go()
      else if (next !== null) this.in(next, () => this.how.unsent())
    })
  }
  nudge(): void {
    if (this.nudged) return
    this.in(NUDGE, () => true)
    this.nudged = true
  }
  private in(ms: number, owed: () => boolean): void {
    this.drop()
    const fire = () => {
      this.nudged = false
      this.how.fire()
    }
    this.timer = inFront(fire, ms, owed)
  }
  private drop(): void {
    this.timer?.()
    this.nudged = false
  }
  stop(): void {
    this.drop()
    this.again = false
  }
}
