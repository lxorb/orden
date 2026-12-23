import { invoke, isRecord } from '../../platform/src/api'
import type { Provider, ProviderKind } from './providers'
import { ai } from './store.svelte'
import { nameIn } from './vault/shelf'

export interface Weekly {
  used: number
  resets: number | null
}
const WEEK_MINUTES = 7 * 24 * 60
const AGAIN = 5 * 60_000
const record = (value: unknown) => (isRecord(value) ? value : null)
function percent(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(100, Math.max(0, value))
}
function moment(value: unknown, seconds: boolean): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return seconds ? value * 1000 : value
  if (typeof value !== 'string') return null
  const at = Date.parse(value)
  return Number.isNaN(at) ? null : at
}
function claudeWeek(said: Record<string, unknown> | null): Weekly | null {
  const week = record(record(said?.rate_limits)?.seven_day)
  const used = percent(week?.utilization)
  return used === null ? null : { used, resets: moment(week?.resets_at, true) }
}
function codexWeek(said: Record<string, unknown> | null): Weekly | null {
  const limits = record(said?.rateLimits)
  const windows = [record(limits?.primary), record(limits?.secondary)].filter(
    (one): one is Record<string, unknown> => percent(one?.usedPercent) !== null,
  )
  const week =
    windows.find((one) => one.windowDurationMins === WEEK_MINUTES) ??
    windows.find((one) => typeof one.windowDurationMins === 'number' && one.windowDurationMins > WEEK_MINUTES / 2)
  if (!week) return null
  return { used: percent(week.usedPercent) ?? 0, resets: moment(week.resetsAt, true) }
}
export function weeklyIn(kind: ProviderKind, said: unknown): Weekly | null {
  if (kind === 'claude-code') return claudeWeek(record(said))
  if (kind === 'codex') return codexWeek(record(said))
  return null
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
    const last = this.asked.get(login)
    if (!force && last !== undefined && Date.now() - last < AGAIN) return
    this.asked.set(login, Date.now())
    const said = await invoke<unknown>('ai_cli_usage', { tool: kind, home: nameIn(login) }).catch(() => undefined)
    if (said === undefined) return
    this.weeks = { ...this.weeks, [login]: weeklyIn(kind, said) }
  }
}
export const usage = /* @__PURE__ */ new Usage()
export const USAGE_EVERY = AGAIN
