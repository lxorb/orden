import { agreed } from '@orden/sync-core'
import { breathe } from '../../platform/src/api'
import { judgedAnew, UNPROVEN } from './arrived'
import { failed, type Core, type Stamp } from './core'
import type { Doc } from './docs'
import { used } from './keeping'
import { holdsDocument, Said, unixLines } from './kinds'
import { project, readFine, readRefused, saidUnsynced, wroteNow } from './project'
import { merges, typedSince } from './rejoin'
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
export async function owedFolded(core: Core, space: SpaceState, refused: boolean): Promise<void> {
  const owes = (entry: EntryRow): boolean => {
    const { id } = entry
    if (!entry.local_path || !holdsDocument(entry.kind)) return false
    if (!core.unread.has(id) && !core.numbers.get(id)?.behind && !unproven(entry)) return false
    if (!refused && (core.unread.get(id) || core.unwrittenFor.has(id))) return false
    return !core.isHeld(id) && !core.pinned.has(id)
  }
  const owed = [...space.entries.values()].filter(owes)
  await judgedAnew(core, space, owed.filter(unproven))
  for (const entry of owed) if (!unproven(entry) && owes(entry)) await foldedOut(core, space, entry)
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
export type Landing = 'go' | 'again' | 'asked' | 'unread'
export function landing(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  disk: string | null,
  words: string | null,
): Promise<Landing> {
  return core.oneAt(`fold:${entry.id}`, async () => {
    const knows = async () =>
      disk === null || (await core.written(entry.id)) === disk || core.sentTo(entry.id).includes(disk)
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
  if (core.numbers.get(id)?.behind) (await core.doc(id))?.saving(words)
  core.sends(id, words)
  used(core, space, id, words.length)
  await core.commit(true).catch((error: unknown) => failed(`${id} is written before its record`, error))
}
function stampTaken(core: Core, space: SpaceState, entry: EntryRow, stamp: Stamp | undefined): void {
  if (stamp) space.put(entry, stamp)
  if (core.stampWaiting.get(entry.id) === stamp) core.stampWaiting.delete(entry.id)
}
async function readAhead(doc: Doc, said: Said | null): Promise<void> {
  doc.open()
  await breathe()
  const same = doc.text() === said?.text
  await breathe()
  if (!said || same) return
  for (const read of [() => said.readable(doc.shape), () => doc.says().canvas]) {
    read()
    await breathe()
  }
}
async function folding(core: Core, space: SpaceState, entry: EntryRow): Promise<boolean> {
  if (!core.firsts.has(space.id)) {
    core.readsAgain(entry.id)
    return false
  }
  if (!entry.local_path || core.isHeld(entry.id)) return false
  const { local_path: path, written_hash: before } = entry
  const written = unproven(entry) ? null : await core.written(entry.id)
  if (written === null) {
    await judgedAnew(core, space, [entry])
    return !unproven(entry)
  }
  const full = space.full(path)
  const stamp = core.stampWaiting.get(entry.id)
  const saved = space.saved.get(entry.id)
  space.saved.delete(entry.id)
  const seen = await space.disk.look(full)
  if (seen === LEFT) core.readsAgain(entry.id)
  else if (seen.kind === 'unread') readRefused(core, entry)
  else if (seen.kind === 'gone') core.unread.set(entry.id, 0)
  if (seen.kind !== 'text') return false
  const read = seen.text
  const file = unixLines(read)
  const doc = await core.doc(entry.id)
  if (!doc) return false
  const answer = core.answers.get(entry.id)
  const asked = answer && !answer.landed ? answer.asked : null
  const known = [asked ?? written, ...core.sentTo(entry.id)] as const
  const foreign = ![written, ...known].includes(file)
  const said = new Said(file)
  if (doc.shape === 'plane') await readAhead(doc, foreign ? said : null)
  if (file !== written) doc.open()
  if (foreign && file !== doc.text()) {
    if (!said.readable(doc.shape)) {
      await unsynced(core, space, entry, full, read)
      return false
    }
    const typedHere = saved?.words === file && saved.over === written && written === doc.text()
    if (!typedHere && !(await space.disk.keep(full, doc.text()))) {
      readRefused(core, entry)
      return false
    }
  }
  const digest = await core.world.digest(file)
  if (!core.current(doc) || entry.local_path !== path || entry.written_hash !== before || core.isHeld(entry.id)) {
    core.readsAgain(entry.id)
    return false
  }
  const landed = (): true => {
    wroteNow(core, space, entry, file, digest)
    if (doc.text() === file) doc.says().digest = digest
    stampTaken(core, space, entry, stamp)
    return true
  }
  const ours = doc.text()
  readFine(core, entry.id)
  if (file === written) {
    if (digest !== before) space.put(entry, { written_hash: digest })
    stampTaken(core, space, entry, stamp)
    return file !== ours
  }
  if (!foreign || file === ours) return landed()
  const base = doc.shape === 'words' ? agreed(file, ...known) : (asked ?? written)
  if (base === ours) {
    doc.becomes(base, said)
    return landed()
  }
  if (answer && asked !== null) {
    typedSince(core, space, doc, answer, base, file)
    return landed()
  }
  const sides = { base, local: file, remote: ours, times: { local: core.world.now(), remote: doc.pendingAt } }
  return merges(core, space, doc, sides, { t: 'file', base, local: file }, null) && landed()
}
