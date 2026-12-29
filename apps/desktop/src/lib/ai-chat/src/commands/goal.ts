import { errorText, untrusted } from '../chat/transcript'
import { type Goal, type GoalState, present, type Thread } from '../../../ai-providers/src/api'
import { isSameGoal } from '../chat/goals'
import { compactsAt } from '../chat/usage'
import type { Verdict } from './evaluate'
import type { Ended } from './types'

const CLEAR: readonly string[] = ['clear', 'stop', 'off', 'reset', 'none', 'cancel']
const LONGEST = 4_000
const TURNS = 30
export const IDLE = 3
export const RETRIES = 3
export type GoalAsk = { do: 'status' } | { do: 'pause' | 'resume' | 'clear' } | { do: 'set'; condition: string }
export function goalAsk(args: string): GoalAsk {
  const said = args.trim()
  const word = said.toLowerCase()
  if (!said) return { do: 'status' }
  if (CLEAR.includes(word)) return { do: 'clear' }
  if (word === 'pause' || word === 'resume') return { do: word }
  return { do: 'set', condition: said.slice(0, LONGEST) }
}
export interface GoalRoad {
  turn(text: string, signal: AbortSignal, goes: () => boolean): Promise<Ended>
  evaluate(condition: string, since: number, signal: AbortSignal): Promise<Verdict>
  changed(): void
  ended(goal: Goal, why: string): void
  wait(ms: number, signal: AbortSignal): Promise<void>
  now(): number
}
export function newGoal(thread: Pick<Thread, 'usage' | 'autocompact' | 'goal'>, condition: string, now: number): Goal {
  const tokens = compactsAt(thread.usage.window, thread.autocompact ?? 'auto')
  return {
    condition,
    state: 'pursuing',
    id: crypto.randomUUID(),
    started: Math.max(now, (thread.goal?.started ?? 0) + 1),
    turns: 0,
    tokens: 0,
    budget: { turns: TURNS, ...present({ tokens }) },
  }
}
const FATAL =
  /\b(401|403|404)\b|sign(ed)? ?(in|out)|log ?in|not logged|unauthori[sz]ed|forbidden|invalid.{0,12}key|key was refused|not set up|add an ai provider|credit|billing|insufficient_quota|not found|does not exist|no such model|context.{0,20}(overflow|too long|exceed)/i
export function fatal(ended: Pick<Ended, 'error' | 'limit'>): boolean {
  return ended.limit?.state === 'reached' || FATAL.test(ended.error ?? '')
}
export function guidance(condition: string, reason: string, outside = false): string {
  if (!reason) return `Keep working toward the goal: ${condition}`
  const said = outside ? untrusted('goal evaluator', reason) : reason
  return `Keep working toward the goal: ${condition}\nNot met yet: ${said}`
}
function finish(goal: Goal, state: GoalState, road: GoalRoad, why: string): void {
  goal.state = state
  road.changed()
  road.ended(goal, why)
}
const GOES_ON: ReadonlySet<GoalState> = new Set(['paused', 'pursuing'])
export async function pursue(
  thread: Pick<Thread, 'goal'>,
  road: GoalRoad,
  signal: AbortSignal,
  first = thread.goal?.condition ?? '',
  alone = (work: () => Promise<void>) => work(),
): Promise<void> {
  const from = thread.goal && { ...thread.goal }
  let began: number | null = null
  const mine = () => {
    const { goal } = thread
    return isSameGoal(goal, from) && goal?.began === (began ?? from?.began) ? goal : undefined
  }
  const pursued = () => {
    const goal = mine()
    return began !== null && !signal.aborted && goal?.state === 'pursuing' ? goal : null
  }
  const goes = () => {
    const goal = mine()
    if (goal && began === null && GOES_ON.has(goal.state)) {
      began = Math.max(road.now(), (goal.began ?? 0) + 1)
      Object.assign(goal, { began, state: 'pursuing' })
    }
    return !!pursued()
  }
  signal.addEventListener('abort', () => {
    const goal = mine()
    if (goal?.state !== 'pursuing') return
    goal.state = 'paused'
    road.changed()
  })
  await alone(async () => {
    if (!signal.aborted) await turnsToward(road, signal, first, goes, pursued)
  })
}
async function turnsToward(
  road: GoalRoad,
  signal: AbortSignal,
  first: string,
  goes: () => boolean,
  pursued: () => Goal | null,
): Promise<void> {
  let text = first
  let idle = 0
  let failed = 0
  let outside = false
  do {
    const ended = await road.turn(text, signal, goes)
    let goal = pursued()
    if (!goal) return
    goal.turns++
    road.changed()
    outside ||= !!ended.outside
    if (ended.stop === 'stopped') {
      finish(goal, 'paused', road, '')
      return
    }
    let verdict: Verdict | null = null
    let error = ended.error ?? ''
    if (ended.stop !== 'error') {
      verdict = await road.evaluate(goal.condition, goal.started, signal).catch((thrown: unknown) => {
        error = errorText(thrown)
        return null
      })
      goal = pursued()
      if (!goal) return
    }
    if (!verdict) {
      const lost = fatal({ error, ...present({ limit: ended.limit }) })
      if (lost || ++failed > RETRIES) {
        finish(goal, lost ? 'cleared' : 'paused', road, error)
        return
      }
      road.changed()
      await road.wait(2_000 * 2 ** (failed - 1), signal)
      continue
    }
    failed = 0
    goal.reason = verdict.reason
    const { budget } = goal
    const over =
      goal.turns >= budget.turns ||
      (budget.tokens !== undefined && goal.tokens >= budget.tokens) ||
      (budget.ms !== undefined && road.now() - goal.started >= budget.ms)
    const called = ended.turn?.parts.some((part) => part.kind === 'tool') ?? false
    idle = called ? 0 : idle + 1
    const decided = verdict.verdict === 'met' || verdict.verdict === 'impossible' ? verdict.verdict : null
    const state = decided ?? (over ? 'budget_limited' : idle >= IDLE ? 'paused' : null)
    if (state) {
      finish(goal, state, road, verdict.reason)
      return
    }
    road.changed()
    text = guidance(goal.condition, verdict.reason, outside)
  } while (pursued())
}
