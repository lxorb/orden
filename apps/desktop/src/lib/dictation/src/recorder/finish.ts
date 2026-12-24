import { sayNotice, unawaited } from '@orden/contracts'
import { account } from '../../../accounts/src/api'
import { log, nameOf, oneAtATime, readText } from '../../../platform/src/api'
import { replaceInNotes, workspace } from '../../../workspace/src/api'
import { extensionOf, recordingName, SOUND } from './container'
import { homeFor, storeIn } from './home'
import { mayRecordInto } from './note'
import { type Piece, pieces, whoRecords } from './pieces'
import { own, UNSAVED } from './take'
import { embedFor } from './transcript'
import { wavWith } from './wav'

const QUIET_FOR = 10 * 60_000
interface Stopped {
  place?: ((embed: string) => void) | undefined
}
export async function finish(id: string, stopped?: Stopped): Promise<void> {
  const held = await pieces.of(id)
  const last = held.at(-1)
  const bytes = await new Blob(held.map((one) => one.bytes)).arrayBuffer()
  if (last && bytes.byteLength) await keep(last, bytes, stopped)
  await pieces.drop(id)
}
async function keep(piece: Piece, bytes: ArrayBuffer, stopped?: Stopped) {
  const { into, started, type } = piece
  const name = recordingName(new Date(started), extensionOf(type))
  const noteThere = (await workspace.noteText(into)) !== null
  const home = homeFor(piece, name, { stopped: !!stopped, noteThere })
  const whole = type === SOUND ? wavWith(new Uint8Array(bytes)).buffer : bytes
  const file = home && (await storeIn(home, whole, name))
  if (!file) throw new Error(UNSAVED)
  unawaited(workspace.loadTree())
  if (!noteThere || home !== into || !mayRecordInto(into)) {
    sayNotice(`Saved to ${nameOf(file)}`)
    return
  }
  const embed = embedFor(nameOf(file))
  const place = stopped?.place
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
export const finishLeft = oneAtATime(async () => {
  await account.looked
  const who = whoRecords()
  if (who === undefined) return
  for (const id of await pieces.recordings(who, null)) {
    if (whoRecords() !== who) return
    const owner = await own(id)
    if (owner === 'taken') continue
    await finishOne(id, owner.by === 'page')
      .catch((error: unknown) => log('warn', `a recording left behind waits: ${String(error)}`))
      .finally(owner.letGo)
  }
})
async function finishOne(id: string, withoutLock: boolean) {
  const written = withoutLock ? (await pieces.last(id))?.written : undefined
  if (written && Date.now() - written < QUIET_FOR) throw new Error('another window may still record it')
  await finish(id)
}
export async function dropOf(user: string): Promise<void> {
  try {
    for (const id of await pieces.recordings(user)) await pieces.drop(id)
  } catch (error) {
    log('warn', `a deleted account's recordings were not dropped: ${String(error)}`)
  }
}
account.forgetWithSession((how, user) => {
  if (how === 'deleted' && user) unawaited(dropOf(user))
})
