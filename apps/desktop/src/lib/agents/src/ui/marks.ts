import type { Worn } from '../../../workspace/src/api'
import { ACTIVE_FOR, type AgentQuestion, type Ask, type Question } from '../../../agent-protocol/src/api'
import type { Seen } from './seen'

export function wornAt(seen: Seen, now: number, colourOf: (agent: string) => string): Record<string, Worn> {
  const worn: Record<string, Worn> = {}
  for (const [tab, { agent, at }] of Object.entries(seen.acting)) {
    const stoppedAt = seen.halted[agent] ?? seen.stopped
    if (tab in seen.tabs || (stoppedAt ?? now) >= at + ACTIVE_FOR) continue
    worn[tab] = { agent, colour: colourOf(agent), stopped: stoppedAt !== null }
  }
  return worn
}
export function nextLapse(seen: Seen, now: number): number | null {
  const ahead = Object.values(seen.acting).flatMap(({ at }) => (at + ACTIVE_FOR > now ? [at + ACTIVE_FOR] : []))
  return ahead.sort((one, other) => one - other)[0] ?? null
}
export function askOf({ id, thread, step, kind, message, choices, placeholder }: AgentQuestion): Ask {
  const options = kind === 'choice' ? choices.map((label) => ({ label, description: '' })) : []
  const question: Question = { question: message, header: '', options, ...(placeholder ? { placeholder } : {}) }
  return { id, thread, step, summary: '', questions: [question] }
}
