import { SvelteSet } from 'svelte/reactivity'
import { unawaited } from '@orden/contracts'
import { found, invoke, quietly } from '../../../platform/src/api'
import type { LocalKind } from '../kinds'
import { ai } from '../store.svelte'
import { nameIn, ownName } from '../vault/shelf'
import type { Limit, Standing } from './heard'
import { standingOf } from './programs'

const WAITS = { first: 3_000, most: 10_000 }
const FOR = 5 * 60_000
interface Plan extends Standing {
  limit: Limit | null
}
export interface LocalAccount {
  id: string
  kind: LocalKind | 'chatgpt'
}
const UNASKED: Plan = { state: 'unknown', program: null, plan: null, account: null, limit: null }
class Plans {
  private logins = $state.raw<Record<string, Plan>>({})
  private watching = new SvelteSet<string>()
  at(login: string): Plan {
    return this.logins[login] ?? UNASKED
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
    const login = await ai.login(id).catch(quietly)
    if (!login) return UNASKED
    if (kind !== 'chatgpt') {
      const said = await invoke('ai_cli_status', { tool: kind, home: nameIn(login) }).catch(quietly)
      if (said === undefined) return this.at(login)
      return this.now(login, standingOf(kind, said))
    }
    const said = await invoke('chatgpt_account', { name: ownName(login) }).catch(quietly)
    if (said === undefined) return this.at(login)
    if (!said) return this.signedOut(login)
    return this.now(login, { state: 'in', account: said.email })
  }
  awaits(id: string): boolean {
    return this.watching.has(id)
  }
  watch(account: LocalAccount): void {
    if (this.watching.has(account.id)) return
    this.watching.add(account.id)
    unawaited(this.watched(account).finally(() => this.watching.delete(account.id)))
  }
  private async watched(account: LocalAccount): Promise<void> {
    const signedIn = async () => (await this.check(account)).state === 'in' || null
    await found(signedIn, { waits: WAITS, within: FOR })
  }
  heard(login: string, limit: Limit): void {
    this.now(login, { limit })
  }
  signedOut(login: string): Plan {
    return this.now(login, { state: 'out', account: null, limit: null })
  }
}
export const plans = /* @__PURE__ */ new Plans()
