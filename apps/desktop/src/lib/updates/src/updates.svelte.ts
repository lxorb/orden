import { onceLoaded, unawaited, pressLoaded } from '@orden/contracts'
import { every, KeptText, longAgo, openExternal, isDesktop, quietly, sinceNow, whenQuiet } from '../../platform/src/api'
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
  private looked = longAgo
  private found: string | null = null
  private typed = longAgo
  private readonly pause = whenQuiet(
    () => this.offer(),
    () => QUIET - this.typed(),
  )
  start(): () => void {
    if (!isDesktop) return () => undefined
    void this.look()
    void import('./news')
      .then((one) => one.newsSince())
      .then((found) => (this.news = found ?? this.news))
      .catch(quietly)
    const stopLooking = every(() => void this.lookIfDue(), TICK)
    const returned = () => void this.lookIfDue()
    const typed = () => (this.typed = sinceNow())
    window.addEventListener('focus', returned)
    window.addEventListener('keydown', typed, true)
    return () => {
      stopLooking()
      this.pause.cancel()
      window.removeEventListener('focus', returned)
      window.removeEventListener('keydown', typed, true)
    }
  }
  private async lookIfDue() {
    if (this.looked() < EVERY) return
    await this.look()
  }
  async check() {
    await this.look()
    if (this.found) this.show(this.found)
  }
  async look() {
    const { channel } = this
    this.looked = sinceNow()
    const found = await look(channel)
    const manager = await managedBy()
    if (channel !== this.channel || found === null || found === this.found) return
    this.found = found
    this.managed = manager !== null
    this.system = updatedBySystem(manager)
    if (!this.managed || this.system || this.told.value !== found) this.offer()
  }
  setChannel(channel: Channel) {
    if (channel === this.channel) return
    this.chosen.change(() => channel)
    this.found = null
    this.dismiss()
    void this.look()
  }
  private offer() {
    if (this.typed() < QUIET) this.pause()
    else if (this.found) this.show(this.found)
  }
  private show(version: string) {
    this.pause.cancel()
    this.ready = version
    if (this.managed && !this.system) this.told.change(() => version)
  }
  async showNews() {
    const found = (await pressLoaded(newsPart)).newsByHand()
    if (found) this.news = found
    else unawaited(openExternal(RELEASES_URL))
  }
  dismiss() {
    this.pause.cancel()
    this.ready = null
  }
}
export const updates = new Updates()
