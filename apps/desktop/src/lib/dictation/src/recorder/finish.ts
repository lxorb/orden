import { sayNotice, unawaited } from '@orden/contracts'
import { holdIfFree, locksWork, log, nameOf, readText } from '../../../platform/src/api'
import { replaceInNotes, storeBeside, workspace } from '../../../workspace/src/api'
import { extensionOf, recordingName } from './container'
import { mayRecordInto } from './note'
import { type Piece, pieces } from './pieces'
import { turnOf, UNSAVED } from './take'
import { embedFor } from './transcript'

export async function finish(id: string, place?: (embed: string) => void): Promise<void> {
  const held = await pieces.of(id)
  const last = held.at(-1)
  const bytes = await new Blob(held.map((one) => one.bytes)).arrayBuffer()
  if (!last || !bytes.byteLength || (await kept(last, bytes, place))) await pieces.drop(id)
}
async function kept({ into, started, type }: Piece, bytes: ArrayBuffer, place?: (embed: string) => void) {
  const file = await storeBeside(bytes, into, recordingName(new Date(started), extensionOf(type)))
  if (!file) throw new Error(UNSAVED)
  unawaited(workspace.loadTree())
  if (!mayRecordInto(into) || (await workspace.noteText(into)) === null) {
    sayNotice(`Saved to ${nameOf(file)}`)
    return true
  }
  const embed = embedFor(nameOf(file))
  place?.(embed)
  const make = (now: string) => (now.includes(embed) ? now : `${now}\n${embed}\n`)
  const how = { anyFile: true, throughLocks: true, undoable: !place }
  if (!(await replaceInNotes(workspace, [{ path: into, make }], how))) throw new Error(UNSAVED)
  return (await readText(into))?.includes(embed) === true
}
export async function finishLeft(): Promise<void> {
  if (!(await locksWork())) return
  for (const id of await pieces.recordings()) {
    const letGo = await holdIfFree(turnOf(id))
    if (!letGo) continue
    await finish(id)
      .catch((error: unknown) => log('warn', `a recording left behind waits: ${String(error)}`))
      .finally(letGo)
  }
}
