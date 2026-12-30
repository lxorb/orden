import { changeText } from '../../file-writes/src/api'
import { forget, isRecord, isString, joinPath, look, PAD_NOTE, pads, stored, without } from '../../platform/src/api'
import { loadUnwritten } from '../../session/src/api'
import { account } from '../../accounts/src/api'
import { workspace } from '../../workspace/src/api'
import { isScratchpad, padPlaces } from './is.svelte'
import { scratchpad } from './pad'
import { joined } from './words'

const OLD_WRITING = 'orden:scratchpad-writing'
function stamp(text: string): string {
  let hash = 2166136261
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 16777619)
  return `${text.length}:${(hash >>> 0).toString(36)}`
}
const joinedOnce = (now: string, words: string) => (now.includes(words.trim()) ? now : joined(now, words))
async function fromOldStore(path: string): Promise<void> {
  const owed = stored(OLD_WRITING)
  if (!isRecord(owed) || !isString(owed.words) || !Array.isArray(owed.over)) return
  const { words, over } = owed
  const { kind } = await changeText(workspace, path, (now) =>
    over.includes(stamp(now)) ? words : joinedOnce(now, words),
  )
  if (kind === 'written') forget(OLD_WRITING)
}
async function fromSession(): Promise<void> {
  const { wordsOnto } = await loadUnwritten()
  for (const { draft } of workspace.closed.stack) {
    const { path } = draft
    if (!draft.dirty || path === null || !isScratchpad(path)) continue
    const { kind } = await changeText(workspace, path, (now) => wordsOnto(draft, 'note', now))
    if (kind === 'written') workspace.closed.wroteAll(path, null, draft.doc)
  }
}
export async function takeFromDeleted(): Promise<void> {
  const { home, loose } = await padPlaces()
  for (const [owner, { folder }] of Object.entries(pads().now)) {
    if (!account.isGone(owner)) continue
    const read = await look(joinPath(joinPath(home, folder), PAD_NOTE))
    if (read.kind === 'unread') continue
    if (read.kind === 'text') {
      const { kind } = await changeText(workspace, loose, (now) => joinedOnce(now, read.text))
      if (kind === 'left') continue
    }
    pads().change((all) => without(all, owner))
  }
}
export async function takeLeftBehind(): Promise<void> {
  await fromOldStore(await scratchpad.loose())
  await fromSession()
}
