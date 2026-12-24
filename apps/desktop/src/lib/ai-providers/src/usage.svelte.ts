import { invoke } from '../../platform/src/api'
import type { ProviderKind } from './kinds'
import type { Provider } from './providers'
import { list, record } from './read'
import { ai } from './store.svelte'
import { nameIn } from './vault/shelf'

export interface Weekly {
  used: number
  resets: number | null
}
const WEEK_MINUTES = 7 * 24 * 60
export const USAGE_EVERY = 5 * 60_000
function weekly(used: unknown, resets: unknown): Weekly | null {
  if (typeof used !== 'number' || !Number.isFinite(used)) return null
  const at = typeof resets === 'number' ? resets * 1000 : Date.parse(String(resets))
  return { used: Math.min(100, Math.max(0, used)), resets: Number.isFinite(at) ? at : null }
}
export function weeklyIn(kind: ProviderKind, said: unknown): Weekly | null {
  if (kind === 'claude-code') {
    const week = record(record(record(said).rate_limits).seven_day)
    return weekly(week.utilization, week.resets_at)
  }
  if (kind !== 'codex') return null
  const { primary, secondary } = record(record(said).rateLimits)
  const windows = list([primary, secondary]).map(record)
  const lasting = (one: Record<string, unknown>) => Number(one.windowDurationMins)
  const week =
    windows.find((one) => lasting(one) === WEEK_MINUTES) ?? windows.find((one) => lasting(one) > WEEK_MINUTES / 2)
  return week ? weekly(week.usedPercent, week.resetsAt) : null
}
class Usage {
  weeks = $state.raw<Record<string, Weekly | null>>({})
  private asked = new Map<string, number>()
  of(id: string): Weekly | null {
    return this.weeks[ai.logins[id] ?? ''] ?? null
  }
  async look({ id, kind }: Pick<Provider, 'id' | 'kind'>, force = false): Promise<void> {
    if (kind !== 'claude-code' && kind !== 'codex') return
    const login = await ai.login(id).catch(() => null)
    if (login === null) return
    if (!force && Date.now() - (this.asked.get(login) ?? -Infinity) < USAGE_EVERY) return
    this.asked.set(login, Date.now())
    const said = await invoke<unknown>('ai_cli_usage', { tool: kind, home: nameIn(login) }).catch(() => undefined)
    if (said === undefined) return
    this.weeks = { ...this.weeks, [login]: weeklyIn(kind, said) }
  }
}
export const usage = /* @__PURE__ */ new Usage()
