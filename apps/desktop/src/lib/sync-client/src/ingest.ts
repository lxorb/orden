import { distance } from '@orden/sync-core'
import { log } from '../../platform/src/api'
import { judgedAnew, UNPROVEN } from './arrived'
import type { Core } from './core'
import { MINE } from './docs'
import { usedChanges } from './keeping'
import { holdsDocument, judge, readable, turn, unixLines } from './kinds'
import { project, readFine, readRefused, saidUnsynced, wroteNow } from './project'
import { keepLosers, typedSince } from './rejoin'
import type { SpaceState } from './places'
import { LEFT } from './root-disk'
import type { Change, EntryRow } from './store'

export async function hashWritten(core: Core, entries: readonly EntryRow[]): Promise<void> {
  for (const entry of entries) {
    if (entry.written_hash !== null) continue
    const text = await core.written(entry.id)
    const digest = text === null ? null : await core.world.digest(text)
    entry.written_hash ??= digest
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
    const folded = await foldedOut(core, space, entry)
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
    changes.push(...(await foldedOut(core, space, entry)))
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
export function foldIn(core: Core, space: SpaceState, entry: EntryRow): Promise<Change[]> {
  return core.oneAt(`fold:${entry.id}`, () => folding(core, space, entry))
}
export async function foldedOut(core: Core, space: SpaceState, entry: EntryRow): Promise<Change[]> {
  const changes = await foldIn(core, space, entry)
  const owed = changes.length || core.numbers.get(entry.id)?.behind
  const doc = owed && !core.isHeld(entry.id) ? await core.doc(entry.id) : null
  return doc ? [...changes, ...(await project(core, space, entry, doc))] : changes
}
async function knownOf(core: Core, id: string): Promise<string[]> {
  const written = await core.written(id)
  return [...(written === null ? [] : [written]), ...core.sentTo(id)]
}
function nearest(known: readonly string[], file: string): string | undefined {
  return known.map((text) => ({ text, far: distance(text, file) })).sort((a, b) => a.far - b.far)[0]?.text
}
export type Landing = 'go' | 'again' | 'asked' | 'unread'
export function landing(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  disk: string | null,
  words: string | null,
): Promise<Landing> {
  return core.oneAt(`fold:${entry.id}`, async () => {
    const knows = async () => disk === null || (await knownOf(core, entry.id)).includes(disk)
    if (await knows()) {
      if (words !== null && words !== disk) await sending(core, space, entry.id, words)
      return 'go'
    }
    await core.commit(await folding(core, space, entry))
    if (core.isHeld(entry.id)) return 'asked'
    return (await knows()) ? 'again' : 'unread'
  })
}
async function sending(core: Core, space: SpaceState, id: string, words: string): Promise<void> {
  core.docs.get(id)?.flush()
  core.sends(id, words)
  await core.commit(usedChanges(core, space, id, words.length)).catch((error: unknown) => {
    log('error', `sync: ${id} is written before its record - ${String(error)}`)
  })
}
async function folding(core: Core, space: SpaceState, entry: EntryRow): Promise<Change[]> {
  if (!core.firsts.has(space.id)) {
    core.unfolded.add(entry.id)
    return []
  }
  if (!entry.local_path || core.isHeld(entry.id)) return []
  if (entry.written_hash === UNPROVEN) return await judgedAnew(core, space, [entry])
  const { local_path: path, written_hash: before } = entry
  const full = core.world.join(space.row.root, path)
  const seen = await space.disk.look(full)
  if (seen === LEFT) core.unfolded.add(entry.id)
  else if (seen.kind === 'unread') readRefused(core, entry)
  else core.unreadFor.delete(entry.id)
  if (seen.kind !== 'text') return []
  const read = seen.text
  const file = unixLines(read)
  const doc = await core.doc(entry.id)
  if (!doc) return []
  const written = await core.written(entry.id)
  const known = await knownOf(core, entry.id)
  const digest = await core.world.digest(file)
  if (!core.current(doc) || entry.local_path !== path || entry.written_hash !== before || core.isHeld(entry.id)) {
    core.unfolded.add(entry.id)
    return []
  }
  const ours = doc.text()
  const answer = core.answers.get(entry.id)
  const asked = answer && !answer.landed ? answer.asked : null
  const ancestor = nearest(asked === null ? known : [...known, asked], file) ?? ours
  if (file !== ancestor && file !== ours && !readable(doc.shape, file)) {
    await unsynced(core, space, entry, full, read)
    return []
  }
  readFine(core, entry.id)
  if (file === written) return []
  if (file === ancestor || file === ours) return wroteNow(core, entry, file, digest)
  if (ancestor === ours) {
    doc.write((live) => turn(doc.shape, live, ancestor, file, MINE))
    doc.flush()
    return wroteNow(core, entry, file, digest)
  }
  if (answer && ancestor === asked) {
    typedSince(core, space, doc, answer, ancestor, file)
    return wroteNow(core, entry, file, digest)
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
    core.hold(doc, { t: 'file', base: ancestor, local: file }, null)
    return []
  }
  const resolution = judged.resolution
  keepLosers(core, space, entry.id, judged.lost, file, ours)
  doc.write((live) => turn(doc.shape, live, ours, resolution, MINE))
  doc.flush()
  return wroteNow(core, entry, file, digest)
}
