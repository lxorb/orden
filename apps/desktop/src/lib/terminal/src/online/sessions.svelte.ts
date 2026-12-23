import { InOrder } from '../../../platform/src/api'
import { hub } from '../../../sync-client/src/api'
import { endSession, type Listed, listed } from './calls'

class OnlineSessions {
  list = $state.raw<Listed[] | null>(null)
  private readonly order = new InOrder()
  async refresh(): Promise<void> {
    const newest = this.order.ask()
    const list = await listed().catch(() => null)
    if (list && newest()) this.list = list
  }
  watch(): () => void {
    return hub.on('terms', () => {
      void this.refresh()
    })
  }
  async end(one: Listed): Promise<void> {
    this.order.past()
    if (this.list) this.list = this.list.filter((other) => other.session !== one.session)
    await endSession(one.term ?? one.session).catch(() => undefined)
    await this.refresh()
  }
}
export const sessions = new OnlineSessions()
