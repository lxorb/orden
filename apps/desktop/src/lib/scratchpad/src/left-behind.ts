import { changeText } from '../../file-writes/src/api'
import { forget, isRecord, isString, samePath, stored } from '../../platform/src/api'
import { loadUnwritten } from '../../session/src/api'
import { workspace } from '../../workspace/src/api'
import { scratchpad } from './pad'
import { joined } from './words'

const OLD_WRITING = 'orden:scratchpad-writing'
function stamp(text: string): string {
  let hash = 2166136261
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 16777619)
  return `${text.length}:${(hash >>> 0).toString(36)}`
}
async function fromOldStore(path: string): Promise<void> {
  const owed = stored(OLD_WRITING)
  if (!isRecord(owed) || !isString(owed.words) || !Array.isArray(owed.over)) return
  const { words, over } = owed
  const { kind } = await changeText(workspace, path, (now) => {
    if (over.includes(stamp(now))) return words
    return now.includes(words.trim()) ? now : joined(now, words)
  })
  if (kind === 'written') forget(OLD_WRITING)
}
async function fromSession(path: string): Promise<void> {
  const { wordsOnto } = await loadUnwritten()
  for (const { draft } of workspace.closed.stack) {
    if (!draft.dirty || !samePath(draft.path, path)) continue
    const { kind } = await changeText(workspace, path, (now) => wordsOnto(draft, 'note', now))
    if (kind === 'written') workspace.closed.wroteAll(path, null, draft.doc)
  }
}
export async function takeLeftBehind(): Promise<void> {
  const path = await scratchpad.where()
  await fromOldStore(path)
  await fromSession(path)
}
