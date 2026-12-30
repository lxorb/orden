import type { Goal, GoalState } from '../../../ai-providers/src/api'

const PLACE: Record<GoalState, number> = {
  pursuing: 0,
  paused: 1,
  budget_limited: 2,
  impossible: 3,
  met: 4,
  cleared: 5,
}
const placeOf = ({ started, id = '', state, began = 0, turns }: Goal): readonly (number | string)[] => [
  started,
  id,
  Number(state === 'cleared'),
  began,
  PLACE[state],
  turns,
]
export function laterGoal(held?: Goal, put?: Goal): Goal | undefined {
  if (!held || !put) return put ?? held
  const [was, now] = [placeOf(held), placeOf(put)]
  const at = now.findIndex((one, i) => one !== was[i])
  return (now[at] ?? 0) >= (was[at] ?? 0) ? put : held
}
export const goalId = ({ id, started }: Goal): string => id ?? String(started)
export const isSameGoal = (one?: Goal, other?: Goal): boolean =>
  one?.id === other?.id && one?.started === other?.started
