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
function windowIn(minutes: unknown, used: unknown, resets: unknown, name = ''): LimitWindow[] {
  if (!isNumber(used)) return []
  const at = typeof resets === 'number' ? resets * 1000 : Date.parse(String(resets))
  return [
    {
      ...(name && { name }),
      minutes: isNumber(minutes) ? minutes : null,
      used: Math.min(100, Math.max(0, used)),
      resets: Number.isFinite(at) ? at : null,
    },
  ]
}
export function windowsIn(kind: ProviderKind, said: unknown): LimitWindow[] | null {
  const {
    rate_limits: claude,
    rate_limits_available: limited,
    rateLimits: codex,
    rateLimitsByLimitId: all,
  } = record(said)
  if (kind === 'claude-code') {
    if (limited === false) return []
    if (!isRecord(claude)) return null
    const weekly = (one: unknown, name = '') => windowIn(WEEK, record(one).utilization, record(one).resets_at, name)
    const hours = record(claude.five_hour)
    const models = list(claude.model_scoped)
      .map((one) => ({ one, name: text(record(one).display_name) }))
      .flatMap(({ one, name }) => (name ? weekly(one, name) : []))
    const without = (model: string) => !models.some((one) => one.name?.includes(model))
    return [
      ...windowIn(5 * HOUR, hours.utilization, hours.resets_at),
      ...weekly(claude.seven_day),
      ...models,
      ...(without('Opus') ? weekly(claude.seven_day_opus, 'Opus') : []),
      ...(without('Sonnet') ? weekly(claude.seven_day_sonnet, 'Sonnet') : []),
    ]
  }
  if (kind !== 'codex' || !isRecord(codex)) return null
  const own = text(codex.limitId) || 'codex'
  const others = Object.entries(record(all)).filter(([id]) => id !== own)
  return [['', codex] as const, ...others].flatMap(([id, one]) => {
    const { primary, secondary, limitName } = record(one)
    return [primary, secondary]
      .map(record)
      .flatMap((each) =>
        windowIn(each.windowDurationMins, each.usedPercent, each.resetsAt, id && (text(limitName) || id)),
      )
  })
}
export function limitOf(windows: readonly LimitWindow[]): Limit | null {
  const [fullest] = windows
    .filter((one) => !one.name)
    .sort((a, b) => b.used - a.used || (b.resets ?? 0) - (a.resets ?? 0))
  if (!fullest) return null
  const { used, resets: until } = fullest
  return { state: used >= 100 ? 'reached' : used >= NEAR ? 'near' : 'fine', until, untilWords: null }
}
