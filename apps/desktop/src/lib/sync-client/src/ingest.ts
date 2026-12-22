import { judgedAnew, UNPROVEN } from './arrived'
import type { Core } from './core'
import { MINE } from './docs'
import { holdsDocument, judge, readable, turn, unixLines } from './kinds'
import { project, readFine, readRefused, saidUnsynced, wrote } from './project'
import { keepLosers } from './rejoin'
import type { SpaceState } from './places'
import { LEFT } from './root-disk'
import { get, type Change, type EntryRow } from './store'

export async function writtenOf(core: Core, id: string): Promise<string | null> {
  const [row] = await core.store.read([get('written', id)])
  return row?.text ?? null
}
export async function hashWritten(core: Core, entries: readonly EntryRow[]): Promise<void> {
  for (const entry of entries) {
    if (entry.written_hash !== null) continue
    const text = await writtenOf(core, entry.id)
    if (text !== null) entry.written_hash = await core.world.digest(text)
  }
}
async function unsynced(core: Core, space: SpaceState, entry: EntryRow, full: string, read: string): Promise<void> {
  if (!read.trim()) return
  const kept = `${entry.id}:${await core.world.digest(read)}`
  if (!core.unsyncedKept.has(kept)) {
    core.unsyncedKept.add(kept)
    await space.disk.keep(full, read)
  }
  saidUnsynced(core, entry)
}
export async function readAgain(core: Core, space: SpaceState): Promise<Change[]> {
  const changes: Change[] = []
  for (const id of [...core.unreadFor.keys()]) {
    const entry = space.entries.get(id)
    if (!entry || entry.kind === 'file') continue
    if (!entry.local_path || !space.isLive(id)) {
      core.unreadFor.delete(id)
      continue
    }
    if (core.isHeld(id) || core.pinned.has(id) || space.foreign(id)) continue
    const folded = await foldIn(core, space, entry)
    changes.push(...folded)
    if (core.unreadFor.has(id) || core.isHeld(id) || folded.length) continue
    const doc = await core.doc(id)
    if (doc) changes.push(...(await project(core, space, entry, doc)))
  }
  return changes
}
export async function foldedLate(core: Core, space: SpaceState): Promise<Change[]> {
  const changes: Change[] = []
  for (const id of [...core.unfolded]) {
    const entry = space.entries.get(id)
    if (!entry) continue
    core.unfolded.delete(id)
    if (core.isHeld(id) || core.pinned.has(id) || space.foreign(id)) continue
    changes.push(...(await foldIn(core, space, entry)))
  }
  const unproven = [...space.entries.values()].filter(
    (entry) =>
      entry.written_hash === UNPROVEN &&
      entry.local_path &&
      holdsDocument(entry.kind) &&
      !core.isHeld(entry.id) &&
      !core.unreadFor.has(entry.id),
  )
  return [...changes, ...(await judgedAnew(core, space, unproven))]
}
export function foldIn(core: Core, space: SpaceState, entry: EntryRow, base?: string): Promise<Change[]> {
  return core.oneAt(`fold:${entry.id}`, () => folding(core, space, entry, base))
}
async function folding(core: Core, space: SpaceState, entry: EntryRow, base?: string): Promise<Change[]> {
  if (!entry.local_path || core.isHeld(entry.id)) return []
  if (entry.written_hash === UNPROVEN) return await judgedAnew(core, space, [entry])
  const full = core.world.join(space.row.root, entry.local_path)
  const seen = await space.disk.look(full)
  if (seen === LEFT) core.unfolded.add(entry.id)
  else if (seen.kind === 'unread') readRefused(core, entry)
  else core.unreadFor.delete(entry.id)
  if (seen.kind !== 'text') return []
  const read = seen.text
  const file = unixLines(read)
  const doc = await core.doc(entry.id)
  if (!doc) return []
  const ours = doc.text()
  const ancestor = base ?? (await writtenOf(core, entry.id)) ?? ours
  if (file !== ancestor && file !== ours && !readable(doc.shape, file)) {
    await unsynced(core, space, entry, full, read)
    return []
  }
  readFine(core, entry.id)
  if (file === ancestor) return []
  if (file === ours) return await wrote(core, entry, file)
  if (ours === ancestor) {
    doc.write((live) => turn(doc.shape, live, ours, file, MINE))
    doc.flush()
    return [...core.docChanges(doc), ...(await wrote(core, entry, file))]
  }
  const times = { local: core.world.now(), remote: doc.pendingAt }
  const judged = judge(doc.shape, ancestor, file, ours, times)
  const held = judged.resolution === null
  if (doc.shape !== 'link') {
    core.classified.push({
      id: entry.id,
      base: ancestor,
      local: file,
      remote: ours,
      times,
      held,
      ...(judged.merged === undefined ? {} : { merged: judged.merged }),
    })
  }
  if (judged.resolution === null) {
    return core.holdChanges(doc, { t: 'file', base: ancestor, local: file }, null)
  }
  const resolution = judged.resolution
  const changes = keepLosers(core, space, entry.id, judged.lost, file, ours)
  doc.write((live) => turn(doc.shape, live, ours, resolution, MINE))
  doc.flush()
  changes.push(...core.docChanges(doc), ...(await wrote(core, entry, file)))
  changes.push(...(await project(core, space, entry, doc)))
  return changes
}
