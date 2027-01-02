import { account, api, type SignIn } from '../../accounts/src/api'
import { invoke, quietly, whenQuiet } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'
import { workspace } from '../../workspace/src/api'

const SOON = 2000
const AT_MOST = 30_000
export type Whereabouts = () => string | null | Promise<string | null>
interface Wrote {
  me: SignIn | null
  where: Whereabouts
  ai: string
}
let waiting: Wrote[] = []
const soon = whenQuiet(() => void send(), SOON, AT_MOST)
export function wroteWithAi(where: Whereabouts, ai: string) {
  waiting.push({ me: account.me, where, ai })
  soon()
}
async function marked(me: SignIn | null, path: string, ai: string) {
  const id = sync.tracked(path)?.id
  if (me && id) return api.tellNoteActivity(me, id, 'ai', ai)
  const content = await workspace.noteText(path)
  if (content) await invoke('snapshot_note', { path, content, ai })
}
async function send() {
  const wrote = waiting
  waiting = []
  await sync.pass().catch(quietly)
  const told: { me: SignIn | null; ai: string; path: string }[] = []
  for (const { me, where, ai } of wrote) {
    const path = await Promise.resolve(where()).catch(quietly)
    if (!path || told.some((one) => one.me === me && one.ai === ai && one.path === path)) continue
    told.push({ me, ai, path })
    await marked(me, path, ai).catch(quietly)
  }
}
