import { onceLoaded, unawaited, pressLoaded } from '@orden/contracts'
import { after, every, KeptText, longAgo, openExternal, isDesktop, quietly, sinceNow } from '../../platform/src/api'
import { asChannel, type Card, type Channel, fetchUpdate, look, RELEASES_URL } from './updater'
import type { News } from './news'

const newsPart = onceLoaded(() => import('./news'))
const EVERY = 6 * 60 * 60 * 1000
const TICK = 10 * 60 * 1000
const QUIET = 5000
class Updates {
  card = $state.raw<Card | null>(null)
  news = $state.raw<News | null>(null)
  private readonly chosen = new KeptText<Channel>('orden:channel', (text) =>
    __APP_VERSION__.includes('-') ? 'unstable' : asChannel(text),
  )
  private readonly told = new KeptText('orden:update-told', (text) => text)
  get channel(): Channel {
    return this.chosen.value
  }
  private looked = longAgo
  private put: string | null = null
  private typed = longAgo
  private rest = (): void => undefined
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
      this.rest()
      window.removeEventListener('focus', returned)
      window.removeEventListener('keydown', typed, true)
    }
  }
  private async lookIfDue() {
    if (this.looked() < EVERY) return
    await this.look()
  }
  async check() {
    await this.look(true)
  }
  async look(asked = false) {
    const { channel } = this
    this.looked = sinceNow()
    const found = await look(channel)
    if (channel !== this.channel) return
    if (asked) this.show(found)
    if (found.kind === 'loading') {
      const fetched = await fetchUpdate(channel, found.version)
      if (channel === this.channel) this.offer(fetched)
    } else if (!asked) this.offer(found)
  }
  setChannel(channel: Channel) {
    if (channel === this.channel) return
    this.chosen.change(() => channel)
    this.dismiss()
    this.put = null
    void this.look()
  }
  private wanted(card: Card) {
    if (!('version' in card) || card.kind === 'unloaded' || card.version === this.put) return false
    return card.kind !== 'news' || card.version !== this.told.value
  }
  private offer(card: Card) {
    const awaited = this.card?.kind === 'loading'
    if (!awaited && !this.wanted(card)) return
    if (awaited || this.typed() >= QUIET) {
      this.show(card)
      return
    }
    this.rest()
    this.rest = after(() => this.offer(card), QUIET - this.typed())
  }
  private show(card: Card) {
    this.rest()
    this.card = card
    if (card.kind === 'news') this.told.change(() => card.version)
  }
  async showNews() {
    const found = (await pressLoaded(newsPart)).newsByHand()
    if (found) this.news = found
    else unawaited(openExternal(RELEASES_URL))
  }
  dismiss() {
    this.rest()
    if (this.card && 'version' in this.card) this.put = this.card.version
    this.card = null
  }
}
export const updates = new Updates()
