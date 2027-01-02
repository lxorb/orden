import { type Call, onDisk, writerOf } from '../../agent-verbs/src/api'
import { wroteWithAi } from '../../history/src/api'
import type { Place } from '../../reader-verbs/src/api'

export function markOwn(call: Call, { place, relative, tab }: { place: Place; relative: string; tab?: string }) {
  if (call.caller.agent && tab === undefined) wroteWithAi(onDisk(place, relative), writerOf(call).name)
}
