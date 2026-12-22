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
}
export function nextPassIn(at: Moment, spread = Math.random()): number {
  if (at.waiting && at.online) return NUDGE
  if (!at.online || at.failed) return retryIn(at, spread)
  if (at.local && !at.waiting) return HIDDEN_FALLBACK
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
  private timer: (() => void) | undefined
  constructor(private readonly how: Passing) {}
  go(): void {
    this.timer?.()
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
    this.in(NUDGE, () => true)
  }
  private in(ms: number, owed: () => boolean): void {
    this.timer?.()
    this.timer = inFront(() => this.how.fire(), ms, owed)
  }
  stop(): void {
    this.timer?.()
    this.again = false
  }
}
