import { type AgentAnswer, type AgentCaller, agentRefusal, STOPPED } from '@orden/contracts'
import type { AgentEvent } from '../../agent-protocol/src/api'

const LAST_WORD = 1000
const STILL_GOING =
  'the time to answer ran out while this was still being done, and it may yet be done: look before asking for it again'
interface Life {
  readonly caller: AgentCaller
  readonly ending: AbortController
}
const living = new Set<Life>()
function stops(heard: AgentEvent, caller: AgentCaller): boolean {
  if (caller.agent === null) return false
  if (heard.kind === 'paused') return heard.agent === caller.agent.id
  if (heard.kind === 'ended') return heard.thread === caller.thread
  return heard.kind === 'stopped'
}
export function stopHeard(event: AgentEvent): void {
  for (const { caller, ending } of living) if (stops(event, caller)) ending.abort(STOPPED)
}
export async function answeredWithin(
  caller: AgentCaller,
  within: unknown,
  run: (over: AbortSignal) => Promise<unknown>,
): Promise<unknown> {
  const life: Life = { caller, ending: new AbortController() }
  living.add(life)
  const timers: ReturnType<typeof setTimeout>[] = []
  const late = new Promise<AgentAnswer>((answer) => {
    if (typeof within !== 'number' || !Number.isFinite(within)) return
    const ms = Math.max(0, within)
    timers.push(
      setTimeout(() => life.ending.abort(), Math.max(0, ms - LAST_WORD)),
      setTimeout(() => answer(agentRefusal('timeout', STILL_GOING)), ms),
    )
  })
  try {
    return await Promise.race([run(life.ending.signal), late])
  } finally {
    living.delete(life)
    for (const timer of timers) clearTimeout(timer)
  }
}
