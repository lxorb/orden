import { type AgentReaderPort, portOf } from '@orden/contracts'
import type { AgentEvent } from '../../agent-protocol/src/api'
import { hearAgents } from '../../automation/src/api'
import type { Call } from './call'
import { Refused } from './problem'

export function readerPort(): AgentReaderPort {
  const port = portOf('agents.reader')
  if (!port.ok) throw new Refused('failed', 'the agents are not running')
  return port.value
}
function stops(heard: AgentEvent, agent: string, thread: string | null): boolean {
  if (heard.kind === 'paused') return heard.agent === agent
  if (heard.kind === 'ended') return heard.thread === thread
  return heard.kind === 'stopped'
}
export function threadOf(call: Call): string | null {
  const caller = call.caller
  return caller.agent === null ? null : (caller.thread ?? null)
}
export function stopRefused(done: string): Refused {
  return new Refused('stopped', `the reader pressed the stop: ${done}`)
}
export async function untilStopped<T>(call: Call, run: (stopped: AbortSignal) => Promise<T>): Promise<T> {
  const halting = new AbortController()
  const agent = call.caller.agent?.id
  if (agent === undefined) return run(halting.signal)
  const thread = threadOf(call)
  const unhear = await hearAgents((heard) => {
    if (stops(heard, agent, thread)) halting.abort()
  })
  try {
    return await run(halting.signal)
  } finally {
    unhear()
  }
}
