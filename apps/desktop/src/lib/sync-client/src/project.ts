import { shownPath } from '@orden/markdown/shown'
import { rowName, shownName } from '../../platform/src/api'
import type { Core } from './core'
import { ChangedSince } from './world'
import type { Doc } from './docs'
import { unixLines } from './kinds'
import { isUnknown, type SpaceState } from './places'
import { put, type Change, type EntryRow } from './store'

export async function wrote(core: Core, entry: EntryRow, text: string): Promise<Change[]> {
  entry.written_hash = await core.world.digest(unixLines(text))
  core.events.file?.({ id: entry.id, text: unixLines(text) })
  return [put('written', { id: entry.id, text: unixLines(text) }), put('entries', { ...entry })]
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
export function readRefused(core: Core, entry: EntryRow): void {
  const times = (core.unreadFor.get(entry.id) ?? 0) + 1
  core.unreadFor.set(entry.id, times)
  if (times >= READS_TO_TELL) saidUnsynced(core, entry)
}
export function readFine(core: Core, id: string): void {
  core.unreadFor.delete(id)
  core.unsyncedTold.delete(id)
}
function wantAgain(core: Core, space: SpaceState, entry: EntryRow, doc: Doc): void {
  core.wanted(space.id).set(entry.id, { docSeq: doc.pulled, epoch: doc.epoch })
}
export function notWritten(core: Core, space: SpaceState, entry: EntryRow, doc: Doc, error: unknown): void {
  wantAgain(core, space, entry, doc)
  const times = (core.unwrittenFor.get(entry.id) ?? 0) + 1
  core.unwrittenFor.set(entry.id, times)
  if (times >= READS_TO_TELL) saidUnsynced(core, entry)
  if (times > 1) return
  const why = error instanceof Error ? error.message : String(error)
  trouble(core, `${shownName(entry.name)} was not written here: ${why}`)
}
export async function project(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  doc: Doc,
  read?: string,
): Promise<Change[]> {
  if (core.pinned.has(entry.id) || space.foreign(entry.id)) return []
  if (isUnknown(space, entry.id)) {
    wantAgain(core, space, entry, doc)
    return []
  }
  const path = entry.local_path || space.placeOf(entry.id)
  if (!path) return []
  const holder = space.at(path)
  if (holder && holder !== entry) return []
  const text = doc.text()
  const { local_path: local, written_hash: written } = entry
  const known = read === undefined ? written : await core.world.digest(unixLines(read))
  const full = core.world.join(space.row.root, path)
  const seen = await core.world.disk.look(full)
  if ((entry.local_path || space.placeOf(entry.id)) !== path) return []
  const was = seen.kind === 'text' ? seen.text : null
  const same = was !== null && unixLines(was) === unixLines(text)
  if (!local && !same && was !== null) return []
  if (!local && !same && seen.kind === 'unread') {
    notWritten(core, space, entry, doc, new Error('its place on the disk will not read'))
    return []
  }
  if (seen.kind === 'unread' && local) {
    readRefused(core, entry)
    return []
  }
  if (same) {
    entry.local_path = path
    const digest = await core.world.digest(unixLines(text))
    return written === digest && local ? [] : await wrote(core, entry, text)
  }
  if (was !== null && local && known !== null) {
    if ((await core.world.digest(unixLines(was))) !== known) {
      core.unfolded.add(entry.id)
      return []
    }
  }
  try {
    if (was?.trim()) await core.world.disk.keep(full, was)
    await core.world.disk.write(full, text, seen)
  } catch (error) {
    if (error instanceof ChangedSince) {
      core.unfolded.add(entry.id)
      return []
    }
    if (core.world.there && !(await core.world.there(space))) wantAgain(core, space, entry, doc)
    else notWritten(core, space, entry, doc, error)
    return []
  }
  if (core.unwrittenFor.delete(entry.id)) readFine(core, entry.id)
  entry.local_path = path
  return await wrote(core, entry, text)
}
export async function setAside(
  core: Core,
  space: SpaceState,
  path: string,
  text: string,
  theirs: string,
): Promise<void> {
  const disk = core.world.disk
  const full = core.world.join(space.row.root, path)
  try {
    if (!disk.trash) throw new Error('this disk has no Recently deleted')
    const seen = await disk.look(full)
    const was = seen.kind === 'text' ? seen.text : null
    if (seen.kind === 'unread') await disk.keep(full, text)
    else if (was === null || unixLines(was) !== unixLines(text)) {
      if (was?.trim()) await disk.keep(full, was)
      await disk.write(full, text, seen)
    }
    await disk.trash(full)
    await disk.write(full, theirs, { kind: 'gone' })
    readOnlyMoved(core, path)
  } catch {
    await disk.keep(full, text)
  }
}
