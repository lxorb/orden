import { shownPath } from '@orden/markdown/shown'
import { RootLeft, rowName, shownName } from '../../platform/src/api'
import type { Core } from './core'
import { used } from './keeping'
import { ChangedSince, type Kept } from './world'
import type { Doc } from './docs'
import { unixLines } from './kinds'
import { type Act, norm, type SpaceState } from './places'
import { LEFT } from './root-disk'
import type { EntryRow } from './store'

export async function wrote(core: Core, space: SpaceState, entry: EntryRow, text: string): Promise<void> {
  const words = unixLines(text)
  wroteNow(core, space, entry, words, await core.world.digest(words))
}
export function wroteNow(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  words: string,
  digest: string,
  local_path = entry.local_path,
): void {
  space.put(entry, { local_path, written_hash: digest })
  if (core.asked.delete(entry.id)) used(core, space, entry.id, words.length)
  core.events.file?.({ id: entry.id, text: words })
  core.landed(entry.id, words)
}
const READS_TO_TELL = 3
export function saidUnsynced(core: Core, entry: EntryRow): void {
  if (core.unsyncedTold.has(entry.id)) return
  core.unsyncedTold.add(entry.id)
  core.events.unsynced?.({ id: entry.id, name: rowName(entry.name, entry.kind === 'folder') })
}
export function trouble(core: Core, words: string): void {
  core.events.said?.(words)
}
export function readOnlyMoved(core: Core, path: string): void {
  trouble(core, `You can only read this space, so your change to ${shownPath(path)} went to Recently deleted`)
}
export function staysHere(core: Core, entry: EntryRow | undefined): void {
  if (!entry || entry.kind === 'folder' || core.toldToStay.has(entry.id)) return
  core.toldToStay.add(entry.id)
  trouble(core, `You can only read this space, so ${shownName(entry.name)} stays on this device`)
}
export function readRefused(core: Core, entry: EntryRow): void {
  const times = (core.unread.get(entry.id) ?? 0) + 1
  core.unread.set(entry.id, times)
  if (times >= READS_TO_TELL) saidUnsynced(core, entry)
}
export function readFine(core: Core, id: string): void {
  core.unread.delete(id)
  core.unsyncedTold.delete(id)
}
export function notWritten(core: Core, entry: EntryRow, error: unknown): void {
  const times = (core.unwrittenFor.get(entry.id) ?? 0) + 1
  core.unwrittenFor.set(entry.id, times)
  if (times >= READS_TO_TELL) saidUnsynced(core, entry)
  if (times > 1) return
  const why = error instanceof Error ? error.message : String(error)
  trouble(core, `${shownName(entry.name)} was not written here: ${why}`)
}
export function project(core: Core, space: SpaceState, entry: EntryRow, doc: Doc): Promise<void> {
  return space.placing([entry.id], (act) => projecting(core, space, entry, doc, act))
}
export async function projected(core: Core, space: SpaceState, entry: EntryRow): Promise<void> {
  const doc = await core.doc(entry.id)
  if (doc) await project(core, space, entry, doc)
}
async function projecting(core: Core, space: SpaceState, entry: EntryRow, doc: Doc, act: Act): Promise<void> {
  if (core.pinned.has(entry.id)) return
  const path = space.belongsAt(entry)
  const full = space.full(path ?? '')
  if ((entry.local_path && core.inHand.has(entry.id)) || (path && core.handOn(norm(space.row.root, full)))) {
    core.readsAgain(entry.id)
    return
  }
  if (!path) return
  const { text, digest: known } = doc.says()
  const words = unixLines(text)
  const digest = known ?? (await core.world.digest(words))
  const { local_path: local, written_hash: written } = entry
  const seen = await space.disk.look(full)
  if (seen === LEFT || space.belongsAt(entry) !== path) return
  const changes = local ? undefined : space.changing(path)
  if (changes) {
    await changes
    return projecting(core, space, entry, doc, act)
  }
  const holder = space.heldAt(path)
  if (holder && holder !== entry) return
  const was = seen.kind === 'text' ? seen.text : null
  const same = was !== null && unixLines(was) === words
  if (!local && !same && was !== null) return
  if (!local && !same && seen.kind === 'unread') {
    notWritten(core, entry, new Error('its place on the disk will not read'))
    return
  }
  if (seen.kind === 'unread' && local) {
    readRefused(core, entry)
    return
  }
  if (same) {
    if (written !== digest || !local) wroteNow(core, space, entry, words, digest, path)
    else doc.filed(words)
    return
  }
  if (was !== null && local && written !== null) {
    if ((await core.world.digest(unixLines(was))) !== written) {
      core.readsAgain(entry.id)
      return
    }
  }
  if (was !== null && space.row.role !== 'read' && doc.learns(was)) return projecting(core, space, entry, doc, act)
  try {
    if (was?.trim() && !(await space.disk.keep(full, was))) {
      readRefused(core, entry)
      return
    }
    await act(entry.id, { t: 'write', to: path, hash: digest }, (disk) => disk.write(full, text, seen))
  } catch (error) {
    if (error instanceof ChangedSince) core.readsAgain(entry.id)
    else if (!(error instanceof RootLeft)) notWritten(core, entry, error)
    return
  }
  if (core.unwrittenFor.delete(entry.id)) readFine(core, entry.id)
  wroteNow(core, space, entry, words, digest, path)
}
export async function setAside(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  { text }: Kept,
  theirs: string,
  act: Act,
): Promise<void> {
  const { disk } = space
  const { id, local_path: path } = entry
  const full = space.full(path)
  try {
    const seen = await disk.look(full)
    const was = seen.kind === 'text' ? seen.text : null
    let mine = seen
    if (seen.kind !== 'unread' && (was === null || unixLines(was) !== unixLines(text))) {
      if (was?.trim() && !(await disk.keep(full, was))) return
      mine = await act(id, { t: 'write', to: path, hash: await core.world.digest(unixLines(text)) }, (hands) =>
        hands.write(full, text, seen),
      )
      if (mine.kind !== 'text') throw new ChangedSince(full)
    }
    const hash = await core.world.digest(unixLines(theirs))
    await act(id, { t: 'remove', from: path }, (hands) => hands.remove(full, { ...mine, kind: 'unread' }))
    await act(id, { t: 'write', to: path, hash }, (hands) => hands.write(full, theirs, { kind: 'gone' }))
    readOnlyMoved(core, path)
  } catch {
    core.readsAgain(id)
  }
}
