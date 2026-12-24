import { whilePursuing } from '../chat/claims'
import { readOutside } from '../chat/transcript'
import type { Goal, GoalState, Thread } from '../../../ai-providers/src/api'
import { tokens } from './account'
import { evaluatorMessages, shown, verdictIn } from './evaluate'
import { goalAsk, guidance, newGoal, pursue, type GoalRoad } from './goal'
import { type Host, waitFor } from './host'
import { loopAsk, loopPrompt, type LoopRoad, runLoop } from './loop'
import { tasks } from './tasks.svelte'

const GOAL_WORDS: Record<GoalState, string> = {
  met: 'Goal met',
  impossible: 'Goal cannot be met',
  budget_limited: 'Goal budget spent',
  paused: 'Goal paused',
  cleared: 'Goal cleared',
  pursuing: 'Goal',
}
function goalStatus(goal: Goal, now: number): string {
  const minutes = Math.round((now - goal.started) / 60_000)
  return [
    `◎ ${GOAL_WORDS[goal.state]}: ${goal.condition}`,
    `${minutes}m, ${goal.turns}/${goal.budget.turns}, ${tokens(goal.tokens)}`,
    goal.reason ?? '',
  ]
    .filter(Boolean)
    .join('\n')
}
function road(host: Host, thread: Thread, signal: AbortSignal): GoalRoad {
  return {
    turn: (text) => host.turn(thread, text, { signal }),
    evaluate: async (condition, since) =>
      verdictIn(await host.ask(thread, evaluatorMessages(condition, shown(thread, since)), signal)),
    changed: () => host.touched(thread),
    ended: (goal, why) => host.line(thread, `◎ ${GOAL_WORDS[goal.state]}${why ? `: ${why}` : ''}`),
    wait: waitFor,
    now: () => Date.now(),
  }
}
function start(host: Host, thread: Thread, { condition }: Goal, first?: string): void {
  tasks.stop(thread.id, 'goal')
  void tasks.during({ thread: thread.id, kind: 'goal', label: condition }, (signal) => {
    signal.addEventListener('abort', () => {
      if (thread.goal?.state !== 'pursuing') return
      thread.goal.state = 'paused'
      host.touched(thread)
    })
    return whilePursuing(thread.id, async () => {
      if (!signal.aborted) await pursue(thread, road(host, thread, signal), signal, first)
    })
  })
}
export function goal(host: Host, thread: Thread, args: string): void {
  const asked = goalAsk(args)
  const held = thread.goal
  switch (asked.do) {
    case 'status':
      host.line(thread, held ? goalStatus(held, Date.now()) : '∅')
      return
    case 'pause':
      tasks.stop(thread.id, 'goal')
      return
    case 'resume':
      if (held?.state === 'paused')
        start(host, thread, held, guidance(held.condition, held.reason ?? '', readOutside(thread.turns)))
      return
    case 'clear':
      tasks.stop(thread.id, 'goal')
      if (held) {
        held.state = 'cleared'
        host.line(thread, `◎ ${GOAL_WORDS.cleared}: ${held.condition}`)
      }
      return
    case 'set': {
      const made = newGoal(thread, asked.condition, Date.now())
      thread.goal = made
      start(host, thread, made)
    }
  }
}
export function loop(host: Host, thread: Thread, args: string): void {
  const asked = loopAsk(args)
  const prompt = loopPrompt(asked, thread)
  const road: LoopRoad = {
    turn: (text, signal) => host.turn(thread, text, { signal }),
    wait: waitFor,
    ended: (why) => host.line(thread, `↻ ${why || '✓'}`),
  }
  void tasks.during({ thread: thread.id, kind: 'loop', label: prompt }, (signal) =>
    runLoop(asked, prompt, road, signal),
  )
}
