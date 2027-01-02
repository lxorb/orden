import { invoke, longAgo, type Passed, quietly, sinceNow } from '../../platform/src/api'
import { KINDS } from './kinds'
import { type LimitWindow, windowsIn } from './limits'
import { plans } from './local/status.svelte'
import type { Provider } from './providers'
import { ai } from './store.svelte'
import { nameIn } from './vault/shelf'

type Windows = readonly LimitWindow[] | null
export const USAGE_EVERY = 5 * 60_000
const UNREAD_FOR = 10_000
class Usage {
  private read = $state.raw<Record<string, Windows>>({})
  private asked = new Map<string, Passed>()
  of(id: string): Windows | undefined {
    return plans.of(id).state === 'in' ? this.read[ai.logins[id] ?? ''] : undefined
  }
  stale(login: string): void {
    this.asked.delete(login)
  }
  async look({ id, kind }: Pick<Provider, 'id' | 'kind'>, force = false): Promise<Windows> {
    if (!KINDS[kind].plan) return []
    if (kind !== 'claude-code' && kind !== 'codex') return null
    const login = await ai.login(id).catch(quietly)
    if (!login) return null
    const was = this.read[login]
    const lasts = was === null ? UNREAD_FOR : USAGE_EVERY
    if (!force && (this.asked.get(login) ?? longAgo)() < lasts) return was ?? null
    this.asked.set(login, sinceNow())
    const said = await invoke('ai_cli_usage', { tool: kind, home: nameIn(login) }).catch(quietly)
    const keyed = async () => (await plans.check({ id, kind })).plan === 'API key'
    const windows = windowsIn(kind, said) ?? ((await keyed()) ? [] : null)
    this.read = { ...this.read, [login]: windows }
    return windows
  }
}
export const usage = /* @__PURE__ */ new Usage()
