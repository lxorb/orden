import type { DownReason } from '@orden/online/wire'
import type { Machine } from '../source'
import { heldLine, type Holder } from '../../../online-link/src/api'
import { refusalWords } from './words'

export const PATIENCE = 45_000
export const BOOT_PATIENCE = 3 * 60_000
const RELINK_GRACE = 5000
type Waiting = 'connecting' | 'starting' | 'restoring'
export type Status =
  | { waiting: Waiting }
  | { failed: string; gone?: true }
  | { held: string; taken: boolean }
  | { press: 'Reconnect' | 'Restart' }
type At =
  { is: 'waiting' } | { is: 'here' } | { is: 'held'; holder: Holder } | { is: 'failed'; words: string; gone: boolean }
interface Clock {
  after(ms: number, run: () => void): () => void
}
const timers: Clock = {
  after: (ms, run) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
}
export function statusLine(status: Status): string {
  if ('failed' in status) return status.failed
  if ('held' in status) return status.held
  if ('press' in status) return status.press
  return {
    starting: 'Starting machine…',
    restoring: 'Restoring…',
    connecting: 'Connecting…',
  }[status.waiting]
}
function downWords(reason: DownReason | undefined): string {
  const refused = reason === 'allowance' || reason === 'budget' || reason === 'off' || reason === 'flag'
  return (refused ? refusalWords(reason) : null) ?? 'Your machine could not start'
}
export class Arrival {
  private at = $state.raw<At>({ is: 'waiting' })
  private linked = $state(false)
  private state = $state<Machine | null>(null)
  private booted = $state(false)
  private link = $state<'up' | 'down' | 'starting'>('up')
  private giveUp: (() => void) | null = null
  constructor(private readonly clock: Clock = timers) {}
  get here(): boolean {
    return this.at.is === 'here'
  }
  get holder(): Holder | null {
    return this.at.is === 'held' ? this.at.holder : null
  }
  get failure(): string | null {
    return this.at.is === 'failed' ? this.at.words : null
  }
  get gone(): boolean {
    return this.at.is === 'failed' && this.at.gone
  }
  get relinking(): boolean {
    return this.link !== 'up'
  }
  get status(): Status {
    if (this.at.is === 'held') return { held: heldLine(this.at.holder), taken: this.at.holder.taken }
    if (this.at.is === 'failed') return this.at.gone ? { failed: this.at.words, gone: true } : { failed: this.at.words }
    if (this.link === 'down') return { waiting: 'connecting' }
    if (this.linked && this.state === 'starting') return { waiting: 'starting' }
    if (this.linked && this.booted) return { waiting: 'restoring' }
    return { waiting: 'connecting' }
  }
  begin(): void {
    this.linked = false
    this.state = null
    this.link = 'up'
    this.lost()
  }
  held(holder: Holder): void {
    this.stop()
    this.at = { is: 'held', holder }
  }
  unheld(): void {
    if (this.at.is === 'held') this.wait()
  }
  relink(link: 'up' | 'down' | 'starting'): void {
    this.link = link
    this.heard()
    if (!this.here) return
    this.stop()
    if (link === 'up') return
    this.giveUp = this.clock.after(RELINK_GRACE, () => {
      this.lost()
      if (link === 'starting') this.machine('starting')
    })
  }
  linkedNow(open: boolean): void {
    this.linked = open
    if (!open && this.at.is !== 'failed') this.wait()
    else this.heard()
  }
  machine(state: Machine, reason?: DownReason): void {
    if (state !== 'starting') this.relink('up')
    else if (this.here) {
      this.relink('starting')
      return
    }
    this.state = state
    if (state === 'starting') this.booted = true
    else if (state === 'asleep' && this.booted && !this.here) {
      this.booted = false
      this.fail(downWords(reason))
      return
    }
    this.heard()
  }
  private lost(): void {
    this.booted = false
    this.wait()
  }
  fail(words: string, gone = false): void {
    this.stop()
    this.at = { is: 'failed', words: words || (refusalWords('other') ?? ''), gone }
  }
  heard(): void {
    if (this.at.is === 'waiting') this.wait()
  }
  arrived(): void {
    this.stop()
    this.link = 'up'
    this.booted = false
    this.at = { is: 'here' }
  }
  stop(): void {
    this.giveUp?.()
    this.giveUp = null
  }
  private wait(): void {
    this.stop()
    if (this.at.is !== 'waiting') this.at = { is: 'waiting' }
    this.giveUp = this.clock.after(this.booted ? BOOT_PATIENCE : PATIENCE, () => {
      this.giveUp = null
      this.fail('')
    })
  }
}
