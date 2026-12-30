import type { DownReason } from '@orden/online/wire'
import type { Machine } from '../source'
import type { Takes } from '../typing'
import { heldLine, type Holder } from '../../../online-link/src/api'
import { whenQuiet } from '../../../platform/src/api'
import { refusalWords } from './words'

export const PATIENCE = 45_000
export const BOOT_PATIENCE = 3 * 60_000
const RELINK_GRACE = 5000
export const CONNECTING = { waiting: 'Connecting…' }
export type Status =
  | { waiting: string }
  | { stuck: string; act: 'Try again' | 'New online terminal' | 'Take back' | 'Take over' }
  | { press: 'Reconnect' | 'Restart' }
type At =
  { is: 'waiting' } | { is: 'here' } | { is: 'held'; holder: Holder } | { is: 'failed'; words: string; gone: boolean }
function downWords(reason: DownReason | undefined): string {
  if (reason === undefined || reason === 'restart') return 'Your machine could not start'
  return refusalWords(reason === 'idle' || reason === 'stopped' ? 'other' : reason)
}
export class Arrival {
  private at = $state.raw<At>({ is: 'waiting' })
  private line = $state<'closed' | 'open' | Machine>('closed')
  private screened = false
  private booted = $state(false)
  private link = $state<'up' | 'down' | 'starting'>('up')
  private readonly tired = whenQuiet(
    () => this.fail(refusalWords('other')),
    () => (this.booted ? BOOT_PATIENCE : PATIENCE),
  )
  private readonly dropped = whenQuiet(() => {
    this.wait()
    if (this.link === 'starting') this.machine('starting')
  }, RELINK_GRACE)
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
  get takes(): Takes {
    if (this.at.is === 'held') return 'never'
    return ['closed', 'open', 'starting'].includes(this.line) || this.link !== 'up' ? 'later' : 'now'
  }
  get status(): Status {
    const at = this.at
    if (at.is === 'held') return { stuck: heldLine(at.holder), act: at.holder.taken ? 'Take back' : 'Take over' }
    if (at.is === 'failed') return { stuck: at.words, act: at.gone ? 'New online terminal' : 'Try again' }
    if (this.link === 'down') return CONNECTING
    if (this.line === 'starting') return { waiting: 'Starting machine…' }
    return this.line !== 'closed' && this.booted ? { waiting: 'Restoring…' } : CONNECTING
  }
  begin(): void {
    this.line = 'closed'
    this.link = 'up'
    this.booted = false
    this.wait()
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
    if (link !== 'up') {
      this.heard()
      if (this.here) this.dropped()
      return
    }
    if (this.booted) {
      this.heard()
      return
    }
    this.dropped.cancel()
    if (this.screened && this.takes === 'now') this.arrived()
    else this.heard()
  }
  linkedNow(open: boolean): void {
    this.line = open ? 'open' : 'closed'
    if (!open && this.at.is !== 'failed') this.wait()
    else this.heard()
  }
  machine(state: Machine, reason?: DownReason): void {
    if (state === 'starting') this.booted = true
    if (state === 'starting' && this.here) {
      this.relink('starting')
      return
    }
    this.line = state
    if (state === 'starting') this.heard()
    else if (state === 'asleep' && this.booted) {
      this.booted = false
      this.fail(downWords(reason))
    } else this.relink('up')
  }
  fail(words: string, gone = false): void {
    this.stop()
    this.at = { is: 'failed', words, gone }
  }
  heard(): void {
    if (this.at.is === 'waiting') this.wait()
  }
  arrived(): void {
    this.stop()
    this.line = 'awake'
    this.screened = true
    this.link = 'up'
    this.booted = false
    this.at = { is: 'here' }
  }
  stop(): void {
    this.tired.cancel()
    this.dropped.cancel()
  }
  private wait(): void {
    this.stop()
    if (this.at.is !== 'waiting') this.at = { is: 'waiting' }
    this.tired()
  }
}
