import { account, api, type SignIn } from '../../accounts/src/api'
import { type Call, onDisk, writerOf } from '../../agent-verbs/src/api'
import { quietly, whenQuiet } from '../../platform/src/api'
import type { Place } from '../../reader-verbs/src/api'
import { sync } from '../../sync-store/src/api'

const SOON = 2000
const AT_MOST = 30_000
interface Mark {
  me: SignIn
  path: string
  agent: string
}
let waiting = new Map<string, Mark>()
const soon = whenQuiet(() => void send(), SOON, AT_MOST)
export function markOwn(call: Call, { place, relative, tab }: { place: Place; relative: string; tab?: string }) {
  const { me } = account
  if (!me || !call.caller.agent || tab !== undefined) return
  const mark = { me, path: onDisk(place, relative), agent: writerOf(call).name }
  waiting.set(`${mark.agent}\n${mark.path}`, mark)
  soon()
}
async function send() {
  const marks = waiting
  waiting = new Map()
  await sync.pass().catch(quietly)
  for (const { me, path, agent } of marks.values()) {
    const id = sync.tracked(path)?.id
    if (id) await api.tellNoteActivity(me, id, 'ai', agent).catch(quietly)
  }
}
