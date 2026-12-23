import { sayNotice, unawaited } from '@orden/contracts'
import { account } from '../../../accounts/src/api'
import { joinPath, log, nameOf, readText, spaceHolding } from '../../../platform/src/api'
import { canWriteAt } from '../../../sharing/src/api'
import { replaceInNotes, storeBeside, workspace } from '../../../workspace/src/api'
import { extensionOf, recordingName } from './container'
import { mayRecordInto } from './note'
import { type Piece, pieces, whoRecords } from './pieces'
import { own, UNSAVED } from './take'
import { embedFor } from './transcript'

export async function finish(id: string, place?: (embed: string) => void): Promise<void> {
  const held = await pieces.of(id)
  const last = held.at(-1)
  const bytes = await new Blob(held.map((one) => one.bytes)).arrayBuffer()
  if (last && bytes.byteLength) await keep(last, bytes, place)
  await pieces.drop(id)
}
async function keep({ into, started, type }: Piece, bytes: ArrayBuffer, place?: (embed: string) => void) {
  const name = recordingName(new Date(started), extensionOf(type))
  const there = (await workspace.noteText(into)) !== null
  const stays = canWriteAt(into) && (there || !!spaceHolding(workspace.spaces, into))
  const open = workspace.activeSpace
  if (!stays && (!open || !canWriteAt(open.root))) throw new Error(UNSAVED)
  const file = await storeBeside(bytes, stays || !open ? into : joinPath(open.root, name), name)
  if (!file) throw new Error(UNSAVED)
  unawaited(workspace.loadTree())
  if (!there || !mayRecordInto(into)) {
    sayNotice(`Saved to ${nameOf(file)}`)
    return
  }
  const embed = embedFor(nameOf(file))
  try {
    place?.(embed)
  } catch (error) {
    log('warn', `a recording goes to the end of its note: ${String(error)}`)
  }
  const make = (now: string) => (now.includes(embed) ? now : `${now}\n${embed}\n`)
  const how = { anyFile: true, throughLocks: true, undoable: !place }
  const written = await replaceInNotes(workspace, [{ path: into, make }], how)
  if (!written || !(await readText(into))?.includes(embed)) throw new Error(UNSAVED)
}
export async function finishLeft(): Promise<void> {
  await account.looked
  const who = whoRecords()
  if (who === undefined) return
  for (const id of await pieces.recordings(who)) {
    if (whoRecords() !== who) return
    const owner = await own(id)
    if (owner === 'taken') continue
    if (owner.by === 'page') log('info', 'without locks this page finishes what was left')
    await finish(id)
      .catch((error: unknown) => log('warn', `a recording left behind waits: ${String(error)}`))
      .finally(owner.letGo)
  }
}
export async function dropOf(user: string): Promise<void> {
  try {
    for (const id of await pieces.recordings(user)) await pieces.drop(id)
  } catch (error) {
    log('warn', `a deleted account's recordings were not dropped: ${String(error)}`)
  }
}
account.forgetWithSession((_kept, accountGone, user) => {
  if (accountGone && user) unawaited(dropOf(user))
})
