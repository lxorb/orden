import { unawaited } from '@orden/contracts'
import { invoke, isRecord, isString, waited } from '../../../platform/src/api'
import type { LocalKind } from '../providers'
import { ai } from '../store.svelte'
import { nameIn } from '../vault/shelf'
import type { Limit } from './heard'
import { saidIn, type Standing, standingOf } from './standing'

const EVERY = 3000
const FOR = 5 * 60_000
interface Plan extends Standing {
  limit: Limit | null
  home: string | null
}
export interface LocalAccount {
  id: string
  kind: LocalKind | 'chatgpt'
}
const unasked = (): Plan => ({
  state: 'unknown',
  program: null,
  plan: null,
  account: null,
  limit: null,
  home: null,
})
class Plans {
  private logins = $state.raw<Record<string, Plan>>({})
  private watching = new Set<string>()
  at(login: string): Plan {
    return this.logins[login] ?? unasked()
  }
  of(id: string): Plan {
    return this.at(ai.logins[id] ?? '')
  }
  private now(login: string, now: Partial<Plan>): Plan {
    const plan = { ...this.at(login), ...now }
    this.logins = { ...this.logins, [login]: plan }
    return plan
  }
  async check({ id, kind }: LocalAccount): Promise<Plan> {
    const login = await ai.login(id).catch(() => null)
    if (login === null) return unasked()
    const name = nameIn(login)
    if (kind === 'chatgpt') {
      const said = await invoke<unknown>('chatgpt_account', { name }).catch(() => null)
      if (!isRecord(said)) return this.signedOut(login)
      return this.now(login, { state: 'in', account: isString(said.email) ? said.email : null })
    }
    const said = await invoke<unknown>('ai_cli_status', { tool: kind, home: name }).catch(() => null)
    const home = (said as { home?: unknown } | null)?.home
    return this.now(login, { ...standingOf(kind, saidIn(said)), home: isString(home) ? home : null })
  }
  watch(account: LocalAccount): void {
    if (this.watching.has(account.id)) return
    this.watching.add(account.id)
    const started = Date.now()
    const again = async () => {
      await waited(EVERY)
      const now = await this.check(account)
      if (now.state === 'in' || Date.now() - started > FOR) this.watching.delete(account.id)
      else unawaited(again())
    }
    void again()
  }
  heard(login: string, limit: Limit): void {
    this.now(login, { limit })
  }
  signedOut(login: string): Plan {
    return this.now(login, { state: 'out', account: null, limit: null })
  }
}
export const plans = /* @__PURE__ */ new Plans()
export type LocalPlans = typeof plans
