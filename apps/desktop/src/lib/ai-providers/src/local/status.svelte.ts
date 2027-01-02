import { SvelteSet } from 'svelte/reactivity'
import { unawaited } from '@orden/contracts'
import { found, invoke, quietly } from '../../../platform/src/api'
import { type Account, accountName } from '../accounts'
import { isLocal, type LocalKind } from '../kinds'
import { ai } from '../store.svelte'
import { nameIn, ownName } from '../vault/shelf'
import type { Standing } from './heard'
import { standingOf } from './programs'

const WAITS = { first: 3_000, most: 10_000 }
const FOR = 5 * 60_000
export interface LocalAccount {
  id: string
  kind: LocalKind | 'chatgpt'
}
const UNASKED: Standing = { state: 'unknown', program: null, plan: null, account: null }
class Plans {
  private logins = $state.raw<Record<string, Standing>>({})
  private watching = new SvelteSet<string>()
  at(login: string): Standing {
    return this.logins[login] ?? UNASKED
  }
  of(id: string): Standing {
    return this.at(ai.logins[id] ?? '')
  }
  private now(login: string, now: Partial<Standing>): Standing {
    const plan = { ...this.at(login), ...now }
    this.logins = { ...this.logins, [login]: plan }
    return plan
  }
  async check({ id, kind }: LocalAccount): Promise<Standing> {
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
  signedOut(login: string): Standing {
    return this.now(login, { state: 'out', account: null })
  }
}
export const plans = /* @__PURE__ */ new Plans()
export function labelOf(account: Account): string {
  const email = isLocal(account.kind) ? plans.of(account.id).account : null
  return account.name || (email ?? ai.seen[account.id] ?? accountName(account))
}
