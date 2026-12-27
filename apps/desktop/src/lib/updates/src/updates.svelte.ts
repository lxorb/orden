import { onceLoaded, unawaited, pressLoaded } from '@orden/contracts'
import { every, KeptText, openExternal, isDesktop, quietly } from '../../platform/src/api'
import { asChannel, type Channel, look, managedBy, RELEASES_URL, updatedBySystem } from './updater'
import type { News } from './news'

const newsPart = onceLoaded(() => import('./news'))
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
  private found: string | null = null
  private typedAt = 0
  private waiting: ReturnType<typeof setTimeout> | undefined
  start(): () => void {
    if (!isDesktop) return () => undefined
    void this.look()
    void import('./news')
      .then((one) => one.newsSince())
      .then((found) => (this.news = found ?? this.news))
      .catch(quietly)
    const stopLooking = every(() => void this.lookIfDue(), TICK)
    const returned = () => void this.lookIfDue()
    const typed = () => (this.typedAt = Date.now())
    window.addEventListener('focus', returned)
    window.addEventListener('keydown', typed, true)
    return () => {
      stopLooking()
      clearTimeout(this.waiting)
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
    if (this.found) this.show(this.found)
  }
  async look() {
    const { channel } = this
    this.lookedAt = Date.now()
    const found = await look(channel)
    const manager = await managedBy()
    if (channel !== this.channel || found === null || found === this.found) return
    this.found = found
    this.managed = manager !== null
    this.system = updatedBySystem(manager)
    if (!this.managed || this.system || this.told.value !== found) this.offer(found)
  }
  setChannel(channel: Channel) {
    if (channel === this.channel) return
    this.chosen.change(() => channel)
    this.found = null
    this.dismiss()
    void this.look()
  }
  private offer(version: string) {
    const quietAt = this.typedAt + QUIET
    if (Date.now() >= quietAt) {
      this.show(version)
      return
    }
    clearTimeout(this.waiting)
    this.waiting = setTimeout(() => this.offer(version), quietAt - Date.now())
  }
  private show(version: string) {
    clearTimeout(this.waiting)
    this.ready = version
    if (this.managed && !this.system) this.told.change(() => version)
  }
  async showNews() {
    const found = (await pressLoaded(newsPart)).newsByHand()
    if (found) this.news = found
    else unawaited(openExternal(RELEASES_URL))
  }
  dismiss() {
    clearTimeout(this.waiting)
    this.ready = null
  }
}
export const updates = new Updates()
