import { distance } from '@orden/sync-core'
import { log } from '../../platform/src/api'
import { judgedAnew, UNPROVEN } from './arrived'
import type { Core } from './core'
import { MINE } from './docs'
import { used } from './keeping'
import { holdsDocument, judge, readable, turn, unixLines } from './kinds'
import { project, readFine, readRefused, saidUnsynced, wroteNow } from './project'
import { keepLosers, typedSince } from './rejoin'
import type { SpaceState } from './places'
import { LEFT } from './root-disk'
import type { EntryRow } from './store'

export async function hashWritten(core: Core, space: SpaceState, entries: readonly EntryRow[]): Promise<void> {
  for (const entry of entries.filter((one) => one.written_hash === null)) {
    const text = await core.written(entry.id)
    const digest = text === null ? null : await core.world.digest(text)
    if (entry.written_hash === null) space.put(entry, { written_hash: digest })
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
export async function readAgain(core: Core, space: SpaceState): Promise<void> {
  for (const id of [...core.unreadFor.keys()]) {
    const entry = space.entries.get(id)
    if (!entry || entry.kind === 'file') continue
    if (!entry.local_path || !space.isLive(id)) {
      core.unreadFor.delete(id)
      continue
    }
    if (core.isHeld(id) || core.pinned.has(id) || space.foreign(id)) continue
    const folded = await foldedOut(core, space, entry)
    if (core.unreadFor.has(id) || core.isHeld(id) || folded) continue
    const doc = await core.doc(id)
    if (doc) await project(core, space, entry, doc)
  }
}
export async function foldedLate(core: Core, space: SpaceState): Promise<void> {
  for (const id of [...core.unfolded]) {
    const entry = space.entries.get(id)
    if (!entry) continue
    core.unfolded.delete(id)
    if (core.isHeld(id) || core.pinned.has(id) || space.foreign(id)) continue
    await foldedOut(core, space, entry)
  }
  const left = [...space.entries.values()].filter(
    (entry) =>
      unproven(entry) &&
      entry.local_path &&
      holdsDocument(entry.kind) &&
      !core.isHeld(entry.id) &&
      !core.unreadFor.has(entry.id),
  )
  await judgedAnew(core, space, left)
}
const unproven = (entry: EntryRow) => entry.written_hash === UNPROVEN
export function foldIn(core: Core, space: SpaceState, entry: EntryRow): Promise<boolean> {
  return core.oneAt(`fold:${entry.id}`, () => folding(core, space, entry))
}
export async function foldedOut(core: Core, space: SpaceState, entry: EntryRow): Promise<boolean> {
  const owed = (await foldIn(core, space, entry)) || !!core.numbers.get(entry.id)?.behind
  const doc = owed && !core.isHeld(entry.id) ? await core.doc(entry.id) : null
  if (doc) await project(core, space, entry, doc)
  return owed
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
    await folding(core, space, entry)
    await core.commit()
    if (core.isHeld(entry.id)) return 'asked'
    return (await knows()) ? 'again' : 'unread'
  })
}
async function sending(core: Core, space: SpaceState, id: string, words: string): Promise<void> {
  core.docs.get(id)?.flush()
  core.sends(id, words)
  used(core, space, id, words.length)
  await core.commit().catch((error: unknown) => {
    log('error', `sync: ${id} is written before its record - ${String(error)}`)
  })
}
async function folding(core: Core, space: SpaceState, entry: EntryRow): Promise<boolean> {
  if (!core.firsts.has(space.id)) {
    core.unfolded.add(entry.id)
    return false
  }
  if (!entry.local_path || core.isHeld(entry.id)) return false
  if (unproven(entry)) {
    await judgedAnew(core, space, [entry])
    return !unproven(entry)
  }
  const { local_path: path, written_hash: before } = entry
  const full = core.world.join(space.row.root, path)
  const seen = await space.disk.look(full)
  if (seen === LEFT) core.unfolded.add(entry.id)
  else if (seen.kind === 'unread') readRefused(core, entry)
  else core.unreadFor.delete(entry.id)
  if (seen.kind !== 'text') return false
  const read = seen.text
  const file = unixLines(read)
  const doc = await core.doc(entry.id)
  if (!doc) return false
  const written = await core.written(entry.id)
  const known = await knownOf(core, entry.id)
  const digest = await core.world.digest(file)
  if (!core.current(doc) || entry.local_path !== path || entry.written_hash !== before || core.isHeld(entry.id)) {
    core.unfolded.add(entry.id)
    return false
  }
  const landed = (): true => {
    wroteNow(core, space, entry, file, digest)
    return true
  }
  const ours = doc.text()
  const answer = core.answers.get(entry.id)
  const asked = answer && !answer.landed ? answer.asked : null
  const ancestor = nearest(asked === null ? known : [...known, asked], file) ?? ours
  if (file !== ancestor && file !== ours && !readable(doc.shape, file)) {
    await unsynced(core, space, entry, full, read)
    return false
  }
  readFine(core, entry.id)
  if (file === written) return false
  if (file === ancestor || file === ours) return landed()
  if (ancestor === ours) {
    doc.write((live) => turn(doc.shape, live, ancestor, file, MINE))
    doc.flush()
    return landed()
  }
  if (answer && ancestor === asked) {
    typedSince(core, space, doc, answer, ancestor, file)
    return landed()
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
    return false
  }
  const resolution = judged.resolution
  keepLosers(core, space, entry.id, judged.lost, file, ours)
  doc.write((live) => turn(doc.shape, live, ours, resolution, MINE))
  doc.flush()
  return landed()
}
