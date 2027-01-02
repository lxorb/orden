import { account, api, type SignIn } from '../../accounts/src/api'
import { type Call, onDisk, writerOf } from '../../agent-verbs/src/api'
import { invoke, quietly, whenQuiet } from '../../platform/src/api'
import { noteWords, type Place } from '../../reader-verbs/src/api'
import { sync } from '../../sync-store/src/api'

const SOON = 2000
const AT_MOST = 30_000
interface Mark {
  me: SignIn | null
  call: Call
  path: string
  relative: string
}
let waiting = new Map<string, Mark>()
const soon = whenQuiet(() => void send(), SOON, AT_MOST)
export function markOwn(call: Call, { place, relative, tab }: { place: Place; relative: string; tab?: string }) {
  if (!call.caller.agent || tab !== undefined) return
  const path = onDisk(place, relative)
  waiting.set(`${writerOf(call).name}\n${path}`, { me: account.me, call, path, relative })
  soon()
}
async function marked({ me, call, path, relative }: Mark) {
  const ai = writerOf(call).name
  const id = sync.tracked(path)?.id
  if (me && id) return api.tellNoteActivity(me, id, 'ai', ai)
  const content = await noteWords(call, path, relative)
  if (content) await invoke('snapshot_note', { path, content, ai })
}
async function send() {
  const marks = waiting
  waiting = new Map()
  await sync.pass().catch(quietly)
  for (const mark of marks.values()) await marked(mark).catch(quietly)
}
