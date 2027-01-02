import { type Call, onDisk } from '../../agent-verbs/src/api'
import { wroteWithAi } from '../../history/src/api'
import type { Place } from '../../reader-verbs/src/api'

export function markOwn(call: Call, { place, relative, tab }: { place: Place; relative: string; tab?: string }) {
  const { agent } = call.caller
  if (!agent || tab !== undefined) return
  wroteWithAi(onDisk(place, relative), agent.builtIn ? agent.name.replace(/^Orden /, '') : agent.name)
}
