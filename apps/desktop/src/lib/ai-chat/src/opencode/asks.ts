import type { Ask } from '../../../agent-protocol/src/api'
import { windows, without } from '../../../platform/src/api'
import { agentMarks } from '../../../workspace/src/api'

const KIND = 'opencode-asks'
const WHICH = 'opencode-asks-now'
const toldBy = new Map<string, string>()
function put(from: string, thread: string, asks: readonly Ask[]): void {
  const others = without(agentMarks.ofOpenCode, thread)
  agentMarks.ofOpenCode = asks.length ? { ...others, [thread]: asks } : others
  if (asks.length) toldBy.set(thread, from)
  else toldBy.delete(thread)
}
export function tellAsks(thread: string, found: readonly Ask[]): void {
  const asks = found.map((one) => ({ ...one, thread }))
  if (JSON.stringify(asks) === JSON.stringify(agentMarks.ofOpenCode[thread] ?? [])) return
  put(windows.me, thread, asks)
  windows.say(KIND, { thread, asks })
}
export function hearAsks(): () => void {
  const told = windows.hear(KIND, (said) => {
    const { from, thread, asks } = said as unknown as { from: string; thread: string; asks: readonly Ask[] }
    put(from, thread, asks)
  })
  const asked = windows.hear(WHICH, () => {
    for (const [thread, asks] of Object.entries(agentMarks.ofOpenCode))
      if (toldBy.get(thread) === windows.me) windows.say(KIND, { thread, asks })
  })
  const gone = windows.hear('bye', ({ from }) => {
    for (const [thread, by] of toldBy) if (by === from) put(by, thread, [])
  })
  windows.say(WHICH)
  return () => {
    told()
    asked()
    gone()
  }
}
