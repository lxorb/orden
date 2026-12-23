import { type AgentHeard, type AgentReaderPort, portOf } from '@orden/contracts'
import type { Call } from './call'
import { Refused } from './problem'

interface Running {
  agent: string
  thread: string | null
  halting: AbortController
}
const running = new Set<Running>()
let hearing: Promise<unknown> | null = null
export function readerPort(): AgentReaderPort {
  const port = portOf('agents.reader')
  if (!port.ok) throw new Refused('failed', 'the agents are not running')
  return port.value
}
function stops(heard: AgentHeard, one: Running): boolean {
  if (heard.kind === 'paused') return heard.agent === one.agent
  if (heard.kind === 'ended') return one.thread !== null && heard.thread === one.thread
  return heard.kind === 'stopped'
}
function heedStops(): Promise<unknown> {
  hearing ??= Promise.resolve()
    .then(() =>
      readerPort().hear((heard) => {
        for (const one of running) if (stops(heard, one)) one.halting.abort()
      }),
    )
    .catch((error: unknown) => {
      hearing = null
      throw error
    })
  return hearing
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
  await heedStops()
  const one = { agent, thread: threadOf(call), halting }
  running.add(one)
  try {
    return await run(halting.signal)
  } finally {
    running.delete(one)
  }
}
