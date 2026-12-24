import { InOrder, quietly } from '../../../platform/src/api'
import { hub } from '../../../sync-client/src/api'
import { orMayRun } from '../or-say'
import { endSession, type Listed, listed } from './calls'

class OnlineSessions {
  list = $state.raw<Listed[] | null>(null)
  private readonly order = new InOrder()
  async refresh(): Promise<void> {
    const newest = this.order.ask()
    const list = await listed().catch(quietly)
    if (list && newest()) this.list = list
  }
  watch(): () => void {
    return hub.on('terms', () => {
      void this.refresh()
    })
  }
  async end(one: Listed): Promise<void> {
    this.order.past()
    const before = this.list
    const without = before?.filter((other) => other.session !== one.session) ?? null
    this.list = without
    const ended = await orMayRun(one.title ?? one.program, endSession(one.term ?? one.session))
    if (!ended && this.list === without) this.list = before
    await this.refresh()
  }
}
export const sessions = new OnlineSessions()
