import { invoke, type Passed, quietly, sinceNow } from '../../platform/src/api'
import { KINDS, type LocalKind } from './kinds'
import { type LimitWindow, windowsIn } from './limits'
import { plans } from './local/status.svelte'
import type { Provider } from './providers'
import { ai } from './store.svelte'
import { nameIn } from './vault/shelf'

type Windows = readonly LimitWindow[] | null
const A_MINUTE = 60_000
export const USAGE_EVERY = 5 * A_MINUTE
const LASTS = USAGE_EVERY + A_MINUTE
class Usage {
  private read = $state.raw<Record<string, { windows: Windows; since: Passed }>>({})
  private now = $state(0)
  private asking = new Map<string, Promise<Windows>>()
  later(): void {
    this.now = Date.now()
  }
  of(id: string): Windows | undefined {
    return plans.of(id).state === 'in' ? this.standing(ai.logins[id] ?? '') : undefined
  }
  private standing(login: string): Windows | undefined {
    const held = this.read[login]
    const now = Math.max(this.now, Date.now())
    if (!held || held.since() > LASTS) return undefined
    return held.windows?.filter(({ resets }) => resets === null || resets > now) ?? null
  }
  async look({ id, kind }: Pick<Provider, 'id' | 'kind'>): Promise<Windows> {
    if (!KINDS[kind].plan) return []
    if (kind !== 'claude-code' && kind !== 'codex') return null
    const login = await ai.login(id).catch(quietly)
    if (!login) return null
    const asking = this.asking.get(login) ?? this.ask(login, { id, kind }).finally(() => this.asking.delete(login))
    this.asking.set(login, asking)
    return asking
  }
  private async ask(login: string, account: { id: string; kind: LocalKind }): Promise<Windows> {
    const since = sinceNow()
    const said = await invoke('ai_cli_usage', { tool: account.kind, home: nameIn(login) }).catch(quietly)
    const keyed = async () => (await plans.check(account)).plan === 'API key'
    const windows = windowsIn(account.kind, said) ?? ((await keyed()) ? [] : null)
    this.read = { ...this.read, [login]: { windows, since } }
    return this.standing(login) ?? null
  }
}
export const usage = /* @__PURE__ */ new Usage()
