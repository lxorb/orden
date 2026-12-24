import { atMoment } from '../../../platform/src/api'
import { whilePursuing } from '../chat/claims'
import { until } from '../chat/stopping'
import { readOutside } from '../chat/transcript'
import type { Goal, GoalState, Thread } from '../../../ai-providers/src/api'
import { tokens } from './account'
import { askOnce } from './conversation'
import { evaluatorMessages, shown, verdictIn } from './evaluate'
import { goalAsk, guidance, newGoal, pursue, type GoalRoad } from './goal'
import { loopAsk, loopPrompt, runLoop } from './loop'
import { tasks } from './tasks.svelte'
import type { Panel } from './types'

const GOAL_WORDS: Record<GoalState, string> = {
  met: 'Goal met',
  impossible: 'Goal cannot be met',
  budget_limited: 'Goal budget spent',
  paused: 'Goal paused',
  cleared: 'Goal cleared',
  pursuing: 'Goal',
}
const goalLine = ({ state }: Goal, more: string) => `◎ ${GOAL_WORDS[state]}${more && `: ${more}`}`
async function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  let stop = (): void => undefined
  const moment = new Promise<void>((done) => (stop = atMoment(Date.now() + ms, done)))
  await until(signal, moment).catch(() => undefined)
  stop()
}
function goalStatus(goal: Goal): string {
  const minutes = Math.round((Date.now() - goal.started) / 60_000)
  const spent = `${minutes}m, ${goal.turns}/${goal.budget.turns}, ${tokens(goal.tokens)}`
  return [goalLine(goal, goal.condition), spent, goal.reason].filter(Boolean).join('\n')
}
const road = (panel: Panel, thread: Thread, signal: AbortSignal): GoalRoad => ({
  turn: (text) => panel.turn(thread, text, { signal }),
  evaluate: async (condition, since) =>
    verdictIn(await askOnce(thread, evaluatorMessages(condition, shown(thread, since)), signal)),
  changed: () => panel.touched(thread),
  ended: (goal, why) => panel.line(thread, goalLine(goal, why)),
  wait: waitFor,
  now: () => Date.now(),
})
function start(panel: Panel, thread: Thread, { condition }: Goal, first?: string): void {
  tasks.stop(thread.id, 'goal')
  void tasks.during({ thread: thread.id, kind: 'goal', label: condition }, (signal) => {
    signal.addEventListener('abort', () => {
      if (thread.goal?.state !== 'pursuing') return
      thread.goal.state = 'paused'
      panel.touched(thread)
    })
    return whilePursuing(thread.id, async () => {
      if (!signal.aborted) await pursue(thread, road(panel, thread, signal), signal, first)
    })
  })
}
export function goal(panel: Panel, thread: Thread, args: string): void {
  const asked = goalAsk(args)
  const held = thread.goal
  switch (asked.do) {
    case 'status':
      panel.line(thread, held ? goalStatus(held) : '∅')
      return
    case 'pause':
      tasks.stop(thread.id, 'goal')
      return
    case 'resume':
      if (held?.state === 'paused')
        start(panel, thread, held, guidance(held.condition, held.reason ?? '', readOutside(thread.turns)))
      return
    case 'clear':
      tasks.stop(thread.id, 'goal')
      if (held) {
        held.state = 'cleared'
        panel.line(thread, goalLine(held, held.condition))
      }
      return
    case 'set': {
      const made = newGoal(thread, asked.condition, Date.now())
      thread.goal = made
      start(panel, thread, made)
    }
  }
}
export function loop(panel: Panel, thread: Thread, args: string): void {
  const asked = loopAsk(args)
  const prompt = loopPrompt(asked, thread)
  const road = {
    turn: (text: string, signal: AbortSignal) => panel.turn(thread, text, { signal }),
    wait: waitFor,
    ended: (why: string) => panel.line(thread, `↻ ${why || '✓'}`),
  }
  void tasks.during({ thread: thread.id, kind: 'loop', label: prompt }, (signal) =>
    runLoop(asked, prompt, road, signal),
  )
}
