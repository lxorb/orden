import type { Effort, Goal, Mode, Thread, Usage } from '../../../ai-providers/src/api'
import { chosenIn } from '../chat/thread-file'
import { answerIn, isNew } from '../chat/threads'

export interface Head {
  id: string
  title: string
  space: string
  parent: string | null
  provider: string
  model: string
  effort: Effort
  mode: Mode
  fast: boolean
  usage: Usage
  archived: boolean
  goal: Goal | null
  kept: boolean
  answer: string | null
}
export function headOf(thread: Thread): Head {
  const { provider, model, effort, fast } = chosenIn(thread)
  return {
    id: thread.id,
    title: thread.title,
    space: thread.space,
    parent: thread.parent ?? null,
    provider,
    model,
    effort,
    mode: thread.mode,
    fast: !!fast,
    usage: { ...thread.usage },
    archived: !!thread.archived,
    goal: thread.goal ? { ...thread.goal, budget: { ...thread.goal.budget } } : null,
    kept: !isNew(thread),
    answer: answerIn(thread),
  }
}
