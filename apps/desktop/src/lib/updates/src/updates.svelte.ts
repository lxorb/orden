import { unawaited } from '@orden/contracts'
import { KeptText, openExternal, isDesktop } from '../../platform/src/api'
import {
  announcedVersion,
  asChannel,
  type Channel,
  discard,
  managedBy,
  hearHandedOn,
  stageUpdate,
  stagedVersion,
  updatedBySystem,
} from './updater'
import type { News } from './news'
import { RELEASES_URL } from './links'

const EVERY = 6 * 60 * 60 * 1000
const TICK = 10 * 60 * 1000
const QUIET = 5000
class Updates {
  ready = $state<string | null>(null)
  news = $state.raw<News | null>(null)
  managed = $state(false)
  system = $state(false)
  private readonly chosen = new KeptText<Channel>('orden:channel', (text) =>
    __APP_VERSION__.includes('-') ? 'unstable' : asChannel(text),
  )
  private readonly told = new KeptText('orden:update-told', (text) => text)
  get channel(): Channel {
    return this.chosen.value
  }
  private lookedAt = 0
  private running: { stream: number; done: Promise<void> } | null = null
  private stream = 0
  private typedAt = 0
  private waiting: ReturnType<typeof setTimeout> | undefined
  start(): () => void {
    if (!isDesktop) return () => undefined
    void this.look()
    void import('./news')
      .then((one) => one.newsSince())
      .then((found) => (this.news = found ?? this.news))
      .catch(() => undefined)
    const timer = setInterval(() => void this.lookIfDue(), TICK)
    const returned = () => void this.lookIfDue()
    const typed = () => (this.typedAt = Date.now())
    const stopHearing = hearHandedOn(() => void this.look())
    window.addEventListener('focus', returned)
    window.addEventListener('keydown', typed, true)
    return () => {
      clearInterval(timer)
      clearTimeout(this.waiting)
      stopHearing()
      window.removeEventListener('focus', returned)
      window.removeEventListener('keydown', typed, true)
    }
  }
  private async lookIfDue() {
    if (Date.now() - this.lookedAt < EVERY) return
    await this.look()
  }
  async check() {
    await this.look()
    const waiting = stagedVersion() ?? announcedVersion()
    if (waiting) this.show(waiting)
  }
  look(): Promise<void> {
    const stream = this.stream
    const before = this.running
    if (before?.stream === stream) return before.done
    const made = before ? before.done.then(() => this.lookOn(stream)) : this.lookOn(stream)
    const done: Promise<void> = made.finally(() => {
      if (this.running?.done === done) this.running = null
    })
    this.running = { stream, done }
    return done
  }
  private async lookOn(stream: number) {
    if (this.stream !== stream) return
    this.lookedAt = Date.now()
    const found = await stageUpdate(this.channel)
    if (this.stream !== stream) {
      await discard()
      return
    }
    const manager = await managedBy()
    this.managed = manager !== null
    this.system = updatedBySystem(manager)
    if (this.managed && !this.system && this.told.value === found) return
    if (found) this.offer(found)
  }
  setChannel(channel: Channel) {
    if (channel === this.channel) return
    this.chosen.change(() => channel)
    this.stream++
    this.dismiss()
    void discard().then(() => this.look())
  }
  private offer(version: string) {
    const since = Date.now() - this.typedAt
    if (since >= QUIET) {
      this.show(version)
      return
    }
    clearTimeout(this.waiting)
    this.waiting = setTimeout(() => this.offer(version), QUIET - since)
  }
  private show(version: string) {
    clearTimeout(this.waiting)
    this.ready = version
    if (this.managed && !this.system) this.told.change(() => version)
  }
  async showNews() {
    const found = (await import('./news')).newsByHand()
    if (found) this.news = found
    else unawaited(openExternal(RELEASES_URL))
  }
  dismiss() {
    clearTimeout(this.waiting)
    this.ready = null
  }
}
export const updates = new Updates()
