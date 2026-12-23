import { dayOf } from '../../platform/src/api'
import { HOUR, MINUTE, piecesIn, spanAt, wholeOf } from './days'
import type { Goal, Span } from './records'

export const LONG_TIMER = 4 * HOUR
export function reachedOf(goal: Goal, spans: readonly Span[], now: number): number {
  const [from, to] = spanAt(goal.per, dayOf(now))
  const mine = (span: Span) => span.activity === goal.activity
  return wholeOf(piecesIn(spans, from, to, now, mine))
}
export function lengthIn(text: string): number | null {
  const said = text.trim().replace(',', '.')
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(said)
  if (clock) return Number(clock[1]) * HOUR + Number(clock[2]) * MINUTE
  return /^(\d{1,3}(\.\d+)?)?$/.test(said) ? Math.round(Number(said) * 60) * MINUTE : null
}
export interface Due {
  key: string
  activity: string | null
  kind: 'goal' | 'timer'
  ms: number
}
export function dueOf(goals: readonly Goal[], spans: readonly Span[], now: number, told: ReadonlySet<string>): Due[] {
  const out: Due[] = []
  for (const goal of goals) {
    const key = `goal:${goal.id}:${spanAt(goal.per, dayOf(now))[0]}`
    if (told.has(key)) continue
    if (reachedOf(goal, spans, now) >= goal.ms) {
      out.push({ key, activity: goal.activity, kind: 'goal', ms: goal.ms })
    }
  }
  for (const span of spans) {
    if (span.end !== null || span.source !== 'timer') continue
    const key = `timer:${span.id}`
    if (!told.has(key) && now - span.start >= LONG_TIMER) {
      out.push({ key, activity: span.activity, kind: 'timer', ms: now - span.start })
    }
  }
  return out
}
