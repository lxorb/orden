import { SvelteMap } from 'svelte/reactivity'
import type { Ask } from '../../../agent-protocol/src/api'
import { agentMarks } from '../../../workspace/src/api'
import type { Part, Turn } from '../../../ai-providers/src/api'

type Tool = Extract<Part, { kind: 'tool' }>
export interface Placed {
  ask: Ask
  part: Tool | undefined
}
const helpers = new SvelteMap<string, string>()
export function helperCalled(id: string, step: string): void {
  helpers.set(id, helpers.get(step) ?? step)
}
export const asksOf = (thread: string | undefined): Ask[] =>
  thread === undefined ? [] : agentMarks.asks.filter((one) => one.thread === thread)
export function asksIn(thread: string | undefined, turns: readonly Turn[]): Placed[] {
  return asksOf(thread).map((ask) => {
    const step = helpers.get(ask.step ?? '') ?? ask.step
    const parts = turns.flatMap((one) => one.parts)
    return { ask, part: parts.filter((one): one is Tool => one.kind === 'tool' && one.id === step).at(-1) }
  })
}
