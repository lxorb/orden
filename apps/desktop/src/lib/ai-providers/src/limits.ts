import { isNumber, isRecord } from '../../platform/src/api'
import type { ProviderKind } from './kinds'
import type { Limit } from './local/heard'
import { list, record, text } from './read'

export interface LimitWindow {
  name?: string
  minutes: number | null
  used: number
  resets: number | null
}
export const NEAR = 80
export const UNREAD = 'Could not be read'
const HOUR = 60
const WEEK = 7 * 24 * HOUR
function windowIn(minutes: unknown, used: unknown, resets: unknown): LimitWindow[] {
  if (!isNumber(used)) return []
  const at = typeof resets === 'number' ? resets * 1000 : Date.parse(String(resets))
  return [
    {
      minutes: isNumber(minutes) ? minutes : null,
      used: Math.min(100, Math.max(0, used)),
      resets: Number.isFinite(at) ? at : null,
    },
  ]
}
export function windowsIn(kind: ProviderKind, said: unknown): LimitWindow[] | null {
  const { rate_limits: claude, rate_limits_available: limited, rateLimits: codex } = record(said)
  if (kind === 'claude-code') {
    if (limited === false) return []
    if (!isRecord(claude)) return null
    const models = list(claude.model_scoped).map(record)
    const [hours, week] = [claude.five_hour, claude.seven_day].map(record)
    return [
      ...windowIn(5 * HOUR, hours?.utilization, hours?.resets_at),
      ...windowIn(WEEK, week?.utilization, week?.resets_at),
      ...models.flatMap(({ display_name: name, utilization, resets_at }) =>
        text(name) ? windowIn(WEEK, utilization, resets_at).map((one) => ({ ...one, name: text(name) })) : [],
      ),
    ]
  }
  if (kind !== 'codex' || !isRecord(codex)) return null
  return [codex.primary, codex.secondary]
    .map(record)
    .flatMap((one) => windowIn(one.windowDurationMins, one.usedPercent, one.resetsAt))
}
export function limitOf(windows: readonly LimitWindow[]): Limit | null {
  const [fullest] = windows
    .filter((one) => !one.name)
    .sort((a, b) => b.used - a.used || (b.resets ?? 0) - (a.resets ?? 0))
  if (!fullest) return null
  const { used, resets: until } = fullest
  return { state: used >= 100 ? 'reached' : used >= NEAR ? 'near' : 'fine', until, untilWords: null }
}
