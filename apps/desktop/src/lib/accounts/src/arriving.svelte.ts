import { SvelteSet } from 'svelte/reactivity'
import { unawaited } from '@orden/contracts'
import { forget, keep, locksHere, storedText, whenQuiet } from '../../platform/src/api'

const STUCK = 6000
const UNSETTLED = 'orden:unsettled'
const SETTLING = 'orden:settling'
class Arriving {
  done = $state(0)
  total = $state<number | null>(null)
  showing = $state(false)
  stuck = $state(false)
  private readonly onTheWay = new SvelteSet<string>()
  private readonly stalling = whenQuiet(() => (this.stuck = true), STUCK)
  readonly said = $derived(
    this.total === null || this.total === 0 ? 'Syncing' : `${Math.min(this.done, this.total)} of ${this.total}`,
  )
  get coming(): ReadonlySet<string> {
    return this.onTheWay
  }
  begin() {
    this.reset()
    this.showing = true
    this.stalling()
  }
  listing(paths: readonly string[]) {
    for (const path of paths) this.onTheWay.add(path)
  }
  prune(has: (path: string) => boolean) {
    for (const path of [...this.onTheWay]) {
      if (has(path)) this.onTheWay.delete(path)
    }
  }
  expect(notes: number) {
    if (!this.showing) return
    this.total = notes
    if (notes === 0) this.settled()
  }
  arrived() {
    if (!this.showing) return
    this.done += 1
    this.stuck = false
    this.stalling()
  }
  settled() {
    this.showing = false
    this.stuck = false
    this.stalling.cancel()
  }
  reset() {
    this.settled()
    this.done = 0
    this.total = null
    this.onTheWay.clear()
  }
}
export const arriving = new Arriving()
export class Settling {
  private at = $state.raw<{ readonly who: string; readonly letGo?: () => void } | null>(null)
  private work: (() => Promise<void>) | null = null
  get on(): boolean {
    return this.at !== null
  }
  doneBy(work: () => Promise<void>) {
    this.work = work
  }
  begin(who: string) {
    this.stop()
    const over = new Promise<void>((letGo) => (this.at = { who, letGo }))
    keep(UNSETTLED, who)
    void locksHere().then((locks) => locks?.request(SETTLING, () => over))
  }
  goOn(who: string) {
    if (this.on || storedText(UNSETTLED) !== who) return
    const at = (this.at = { who })
    const turn = async () => {
      if (this.at !== at) return
      if (storedText(UNSETTLED) !== who || !this.work) this.done()
      else await this.work()
    }
    unawaited(this.inTurn(turn))
  }
  private async inTurn(turn: () => Promise<void>) {
    const locks = await locksHere()
    await (locks ? locks.request(SETTLING, turn) : turn())
  }
  done() {
    if (storedText(UNSETTLED) === this.at?.who) forget(UNSETTLED)
    this.stop()
  }
  leave() {
    if (this.at?.letGo) this.done()
  }
  stop() {
    this.at?.letGo?.()
    this.at = null
  }
}
