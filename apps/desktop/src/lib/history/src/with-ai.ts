import { account, api, type SignIn } from '../../accounts/src/api'
import { invoke, quietly, whenQuiet } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'
import { workspace } from '../../workspace/src/api'

const SOON = 2000
const AT_MOST = 30_000
interface Wrote {
  me: SignIn | null
  path: string
  ai: string
}
let waiting = new Map<string, Wrote>()
const soon = whenQuiet(() => void send(), SOON, AT_MOST)
export function wroteWithAi(path: string, ai: string) {
  waiting.set(`${ai}\n${path}`, { me: account.me, path, ai })
  soon()
}
async function marked({ me, path, ai }: Wrote) {
  const id = sync.tracked(path)?.id
  if (me && id) return api.tellNoteActivity(me, id, 'ai', ai)
  const content = await workspace.noteText(path)
  if (content) await invoke('snapshot_note', { path, content, ai })
}
async function send() {
  const wrote = waiting
  waiting = new Map()
  await sync.pass().catch(quietly)
  for (const one of wrote.values()) await marked(one).catch(quietly)
}
