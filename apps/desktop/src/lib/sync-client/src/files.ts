import { contentsOf, type Read } from '@orden/contracts'
import { OPS_BATCH, type CreateOp, type Op } from '@orden/sync-core'
import type { Core, Refusal } from './core'
import { shownName } from '../../platform/src/api'
import { project, readFine, readOnlyMoved, readRefused, saidUnsynced, trouble } from './project'
import { holdsDocument, shapeOf, unixLines } from './kinds'
import type { Outboxed, SpaceState } from './places'
import type { RootDisk } from './root-disk'
import type { EntryRow } from './store'
import { ChangedSince } from './world'

const LARGEST = 64 * 1024 * 1024
const REFUSED_WAIT = 5 * 60_000
const REFUSED_LONGEST = 60 * 60_000
const SPREAD = 0.3
export type Replaced =
  | { ok: true; seq: number }
  | { moved: { hash: string; size: number; at: number } }
  | { gone: true }
  | { lost: true }
  | { refused: 'role' }
export interface Blobs {
  read(path: string): Promise<Uint8Array | null>
  write(path: string, bytes: Uint8Array, was: Read): Promise<void>
  size?(path: string): Promise<number | null>
  hashOf?(path: string): Promise<string | null>
  hash(bytes: Uint8Array): Promise<string>
  up(hash: string, bytes: Uint8Array, space?: string): Promise<boolean | 'full' | null>
  down(space: string, id: string): Promise<Uint8Array | 'gone' | null>
  replace(space: string, id: string, hash: string, base: string): Promise<Replaced | null>
  have?(space: string, hashes: string[]): Promise<Set<string> | null>
}
const LOST_EVERY = 6 * 60 * 60_000
const ASKED_AT_ONCE = 90
async function readBytes(
  core: Core,
  space: SpaceState,
  path: string,
): Promise<{ bytes: Uint8Array; hash: string } | 'large' | 'unread' | null> {
  const blobs = core.world.blobs
  if (!blobs || !path) return null
  const full = core.world.join(space.row.root, path)
  if (((await space.disk.sizeOf(full)) ?? 0) > LARGEST) return 'large'
  const bytes = await space.disk.readBytes(full)
  if (!bytes) return (await space.disk.exists(full)) ? 'unread' : null
  if (bytes.byteLength > LARGEST) return 'large'
  return { bytes, hash: await blobs.hash(bytes) }
}
const GONE: Read = { kind: 'gone' }
async function seen(core: Core, space: SpaceState, entry: EntryRow) {
  if (!entry.local_path) return null
  const full = core.world.join(space.row.root, entry.local_path)
  const size = await space.disk.sizeOf(full)
  if ((size ?? 0) > LARGEST) return 'large'
  const was = await space.disk.look(full)
  if (was.kind === 'gone') return null
  const hash = await contentsOf(was, (words) => core.world.digest(words))
  return hash === null ? 'unread' : { was, hash, size }
}
export async function still(core: Core, space: SpaceState, entry: EntryRow, hash: string | null) {
  const here = await seen(core, space, entry)
  if (here === null) return GONE
  if (typeof here !== 'string' && here.hash === hash) return here.was
  if (here === 'large') return here
  core.touched.add(entry.id)
  return null
}
export async function leaving(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  run: (disk: RootDisk, full: string) => Promise<void>,
): Promise<boolean> {
  const full = space.full(entry.local_path)
  core.letGo(entry.id)
  const left = await space.leaves(entry, (disk) => run(disk, full)).catch(() => false)
  if (!left) core.touched.add(entry.id)
  await core.commit()
  return left
}
export const tookAway = (core: Core, space: SpaceState, entry: EntryRow, was: Read): Promise<boolean> =>
  leaving(core, space, entry, async (disk, full) => {
    if (was.kind !== 'gone') await disk.remove(full, was)
  })
async function inStep(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  { hash, size }: { hash: string; size: number | null },
  mark: object | undefined,
) {
  core.touched.settled(entry.id, mark)
  const stamp = core.touched.has(entry.id) ? undefined : core.stampWaiting.get(entry.id)
  if (stamp) core.stampWaiting.delete(entry.id)
  if (entry.written_hash === hash && !stamp) return
  space.put(entry, { written_hash: hash, size: size ?? entry.size, mtime: stamp?.mtime ?? entry.mtime })
  await core.commit()
}
function cannotJudge(core: Core, entry: EntryRow, how: 'large' | 'unread'): void {
  if (how === 'large') saidUnsynced(core, entry)
  else readRefused(core, entry)
}
export async function fileMade(
  core: Core,
  space: SpaceState,
  path: string,
): Promise<{ written_hash: string; size: number } | null> {
  const read = await readBytes(core, space, path)
  return read && typeof read !== 'string' ? { written_hash: read.hash, size: read.bytes.byteLength } : null
}
export interface Room {
  full: boolean
  least?: number
  readonly unanswered: Map<string, string>
}
const UNANSWERED_AT_MOST = 2
const UNANSWERED_TO_TELL = 2
const stalled = (room: Room): boolean => room.unanswered.size >= UNANSWERED_AT_MOST
export interface Making {
  readonly ready: Set<string>
  readonly held: Set<string>
  readonly looked: Set<string>
}
function makesFile(one: Outboxed): CreateOp | null {
  if (one.record.t !== 'op' || one.record.sent) return null
  const op = one.record.op
  return op.t === 'create' && op.kind === 'file' ? op : null
}
export function goes(space: SpaceState, one: Outboxed, making: Making): boolean {
  if (one.record.t !== 'op') return false
  return one.record.sent === true || !(making.held.has(one.record.op.id) || waitsForRight(space, one))
}
export function waitsForRight(space: SpaceState, { record }: Outboxed): boolean {
  return space.row.role === 'read' && record.t === 'op' && !record.sent && waitingCreate(space, record.op.id)
}
export function nextOps(space: SpaceState, making: Making): Outboxed[] {
  const batch: Outboxed[] = []
  const sent = (one: Outboxed) => one.record.t === 'op' && one.record.sent === true
  const unanswered = space.outbox.some(sent)
  for (const one of space.outbox) {
    if (batch.length === OPS_BATCH) break
    if (!goes(space, one, making) || (unanswered && !sent(one))) continue
    const create = makesFile(one)
    if (create && !making.ready.has(create.op)) break
    batch.push(one)
  }
  return batch
}
async function keptOf(core: Core, space: SpaceState, hashes: Iterable<string>): Promise<Set<string> | null> {
  const blobs = core.world.blobs
  const asked = [...new Set(hashes)]
  const kept = new Set<string>()
  for (let from = 0; from < asked.length; from += ASKED_AT_ONCE) {
    const some = (await blobs?.have?.(space.id, asked.slice(from, from + ASKED_AT_ONCE))) ?? null
    if (!some) return null
    for (const hash of some) kept.add(hash)
  }
  return kept
}
async function raised(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  read: { bytes: Uint8Array; hash: string },
  room: Room,
  kept: ReadonlySet<string> | null,
): Promise<boolean> {
  if (kept?.has(read.hash)) return true
  if (stalled(room) || resting(core, entry.id, read.hash, room)) return false
  const size = read.bytes.byteLength
  const fits = room.least === undefined || size < room.least
  const stored = fits ? await core.world.blobs?.up(read.hash, read.bytes, space.id) : 'full'
  if (stored === null || stored === undefined) {
    room.unanswered.set(entry.id, read.hash)
    return false
  }
  if (stored === 'full' && fits) room.least = size
  return taken(core, entry, read.hash, stored, room)
}
export async function holdUnread(core: Core, space: SpaceState, making: Making): Promise<void> {
  for (const one of space.outbox) {
    if (one.record.t !== 'op' || one.record.sent) continue
    const op = one.record.op
    if (op.t !== 'create' || !shapeOf(op.kind) || making.held.has(op.id) || making.looked.has(op.id)) continue
    making.looked.add(op.id)
    const entry = space.entries.get(op.id)
    if (!entry?.local_path || (await core.doc(op.id))?.text()) continue
    if ((await space.disk.look(core.world.join(space.row.root, entry.local_path))).kind !== 'unread') continue
    making.held.add(op.id)
    readRefused(core, entry)
  }
}
export async function bringMade(
  core: Core,
  space: SpaceState,
  alive: () => boolean,
  room: Room,
  making: Making,
): Promise<boolean> {
  const due = space.outbox
    .filter((one) => goes(space, one, making))
    .slice(0, OPS_BATCH)
    .flatMap((one) => {
      const op = makesFile(one)
      return op && !making.ready.has(op.op) ? [{ one, op }] : []
    })
  const asked = due.flatMap(({ op }) => (op.hash && !rests(core, op.id) ? [op.hash] : []))
  const kept = (stalled(room) ? null : await keptOf(core, space, asked)) ?? new Set<string>()
  if (!alive()) return false
  let sent = 0
  for (const { one, op } of due) {
    if (sent >= LARGEST) break
    if (stalled(room)) {
      making.held.add(op.id)
      continue
    }
    const entry = space.entries.get(op.id)
    const read = entry ? await readBytes(core, space, entry.local_path) : null
    if (!entry || !read) {
      making.ready.add(op.op)
      continue
    }
    if (typeof read === 'string') {
      cannotJudge(core, entry, read)
      rest(core, op.id, '', 'refused')
      making.held.add(op.id)
      continue
    }
    readFine(core, op.id)
    const there = await raised(core, space, entry, read, room, kept)
    if (!alive()) return false
    if (!there) {
      making.held.add(op.id)
      continue
    }
    if (!kept.has(read.hash)) sent += read.bytes.byteLength
    kept.add(read.hash)
    making.ready.add(op.op)
    const now = makesFile(one)
    if (now && now.hash !== read.hash) {
      space.reword(one, { t: 'op', op: { ...now, hash: read.hash } })
      space.put(entry, { written_hash: read.hash, size: read.bytes.byteLength })
      await core.commit()
    }
  }
  return true
}
export async function lostBytes(core: Core, space: SpaceState, ops: readonly Op[]): Promise<Map<string, string>> {
  const lost = new Map<string, string>()
  if (!core.world.blobs?.have) return lost
  for (const op of ops) {
    const path = space.entries.get(op.id)?.local_path
    if (op.t !== 'create' || op.kind !== 'file' || !op.hash || !path) continue
    if (await space.disk.exists(core.world.join(space.row.root, path))) lost.set(op.id, op.hash)
  }
  const kept = await keptOf(core, space, lost.values())
  for (const [id, hash] of lost) if (kept?.has(hash)) lost.delete(id)
  return lost
}
export async function settleFiles(core: Core, space: SpaceState, alive: () => boolean, room: Room): Promise<boolean> {
  const blobs = core.world.blobs
  if (!blobs || !(await space.disk.here())) return true
  const sent = async (entry: EntryRow, hash: string): Promise<Replaced | null> => {
    if (stalled(room) || resting(core, entry.id, hash, room)) return null
    const kept = await keptOf(core, space, [hash])
    const read = await readBytes(core, space, entry.local_path)
    if (read === 'large') {
      saidUnsynced(core, entry)
      rest(core, entry.id, hash, 'refused')
    }
    if (!read || typeof read === 'string' || read.hash !== hash) return null
    if (!(await raised(core, space, entry, read, room, kept)) || !alive()) return null
    const answer = await blobs.replace(space.id, entry.id, hash, entry.file_key ?? '')
    if (answer) space.put(entry, { size: read.bytes.byteLength })
    else room.unanswered.set(entry.id, hash)
    return answer
  }
  for (const entry of [...space.entries.values()]) {
    if (entry.kind !== 'file' || entry.seq === null) continue
    const heardGone = entry.deleted && entry.local_path !== '' && core.touched.has(entry.id)
    if (entry.deleted && !heardGone) continue
    if (core.isHeld(entry.id) || (!heardGone && !space.isLive(entry.id)) || space.foreign(entry.id)) continue
    if (waitingCreate(space, entry.id)) continue
    const path = entry.local_path || space.placeOf(entry.id)
    if (!path) continue
    const changedThere = entry.file_key !== null && entry.file_key !== entry.written_hash
    if (!core.touched.has(entry.id) && !changedThere && entry.local_path) continue
    const mark = core.touched.mark(entry.id)
    const here = await seen(core, space, entry)
    if (typeof here === 'string') {
      cannotJudge(core, entry, here)
      if (here === 'large') core.touched.settled(entry.id, mark)
      else core.touched.add(entry.id)
      continue
    }
    readFine(core, entry.id)
    const changedHere = here !== null && here.hash !== entry.written_hash
    if (here?.hash === entry.file_key) {
      await inStep(core, space, entry, here, mark)
      continue
    }
    if (changedHere && space.row.role === 'read') {
      if (!(await readOnlyHere(core, space, entry, here.was))) continue
    } else if (changedHere && changedThere) {
      await holdFile(core, entry, here.hash)
    } else if (changedHere) {
      const answer = await sent(entry, here.hash)
      if (!alive()) return false
      if (!answer) continue
      if ('ok' in answer) {
        core.refusedBytes.delete(entry.id)
        space.put(entry, { file_key: here.hash, written_hash: here.hash })
        await core.commit()
        if (heardGone) continue
        const since = core.touched.mark(entry.id)
        const now = await seen(core, space, entry)
        if (typeof now === 'object' && now?.hash === here.hash) await inStep(core, space, entry, now, since)
        continue
      }
      if ('lost' in answer) {
        room.unanswered.set(entry.id, here.hash)
        continue
      } else if ('gone' in answer && heardGone) {
        rest(core, entry.id, here.hash, 'refused')
        continue
      } else if ('moved' in answer) {
        space.put(entry, { file_key: answer.moved.hash })
        await holdFile(core, entry, here.hash, answer.moved.at)
      } else if ('refused' in answer && !(await readOnlyHere(core, space, entry, here.was))) continue
    }
    core.touched.settled(entry.id, mark)
    if (heardGone || core.isHeld(entry.id)) continue
    if (changedThere || !entry.local_path) {
      const full = core.world.join(space.row.root, path)
      if (!entry.local_path) {
        const holder = space.knownAt(path)
        if (holder && holder !== entry) continue
        if (await space.disk.exists(full)) {
          await claimed(core, space, entry, path)
          continue
        }
      }
      const coming = entry.file_key ?? ''
      if (stalled(room) || resting(core, entry.id, coming, room)) continue
      const bytes = await blobs.down(space.id, entry.id)
      const hash = bytes instanceof Uint8Array ? await blobs.hash(bytes) : ''
      if (!alive()) return false
      if (bytes === null || (bytes !== 'gone' && coming && hash !== coming)) {
        room.unanswered.set(entry.id, coming)
        continue
      }
      core.refusedBytes.delete(entry.id)
      if (bytes === 'gone') continue
      try {
        await space.placing([entry.id], async (act) => {
          if (core.inHand.has(entry.id) || (entry.local_path || path) !== path) throw new ChangedSince(full)
          const was = entry.local_path && here ? here.was : GONE
          await act(entry.id, { t: 'write', to: path, hash }, (disk) => disk.writeBytes(full, bytes, was))
          space.put(entry, { local_path: path, file_key: hash, written_hash: hash, size: bytes.byteLength })
        })
      } catch (error) {
        if (!(error instanceof ChangedSince)) continue
        if (entry.local_path) core.touched.add(entry.id)
        else await claimed(core, space, entry, path)
        continue
      }
      space.changed()
      await core.commit()
    }
  }
  return true
}
export async function recoverLost(core: Core, space: SpaceState, alive: () => boolean, room: Room): Promise<boolean> {
  const blobs = core.world.blobs
  if (!blobs?.have || core.world.now() - space.lostCheckedAt < LOST_EVERY) return true
  if (!(await space.disk.here())) return true
  space.lostCheckedAt = core.world.now()
  const inStep = [...space.entries.values()].filter(
    (entry) =>
      entry.kind === 'file' &&
      !entry.deleted &&
      entry.seq !== null &&
      entry.local_path &&
      entry.file_key !== null &&
      entry.file_key === entry.written_hash &&
      space.isLive(entry.id) &&
      !space.foreign(entry.id) &&
      !core.isHeld(entry.id),
  )
  for (let from = 0; from < inStep.length; from += ASKED_AT_ONCE) {
    const batch = inStep.slice(from, from + ASKED_AT_ONCE)
    const kept = await blobs.have(space.id, [...new Set(batch.map((entry) => entry.file_key ?? ''))])
    if (!alive()) return false
    if (kept === null) return true
    for (const entry of batch) {
      if (entry.file_key === null || kept.has(entry.file_key)) continue
      const here = await readBytes(core, space, entry.local_path)
      if (!here || typeof here === 'string' || here.hash !== entry.file_key) continue
      const stored = await blobs.up(here.hash, here.bytes, space.id)
      if (!alive() || stored === null) return false
      if (taken(core, entry, here.hash, stored, room)) core.refusedBytes.delete(entry.id)
    }
  }
  return true
}
function rests(core: Core, id: string): boolean {
  const refused = core.refusedBytes.get(id)
  if (!refused) return false
  const was = core.world.now() - refused.at
  return was >= 0 && was < refused.wait
}
function resting(core: Core, id: string, hash: string, room: Room): boolean {
  const refused = core.refusedBytes.get(id)
  if (!refused) return false
  if (refused.hash !== hash) {
    core.refusedBytes.delete(id)
    return false
  }
  if (!rests(core, id)) return false
  if (refused.why === 'full') room.full = true
  return true
}
function rest(core: Core, id: string, hash: string, why: Refusal['why']): number {
  const before = core.refusedBytes.get(id)
  const times = before?.hash === hash ? before.times + 1 : 1
  const doubled = why === 'unanswered' ? times - 2 : times - 1
  const longest = doubled < 0 ? 0 : Math.min(REFUSED_WAIT * 2 ** doubled, REFUSED_LONGEST)
  const wait = longest * (1 - SPREAD * core.world.random())
  core.refusedBytes.set(id, { why, at: core.world.now(), hash, times, wait })
  return times
}
export function restUnanswered(core: Core, space: SpaceState, room: Room): void {
  for (const [id, hash] of room.unanswered) {
    const times = rest(core, id, hash, 'unanswered')
    const entry = space.entries.get(id)
    if (entry && times === UNANSWERED_TO_TELL) saidUnsynced(core, entry)
  }
}
export function restNoLonger(core: Core): void {
  for (const refused of core.refusedBytes.values()) refused.wait = 0
}
function taken(core: Core, entry: EntryRow, hash: string, stored: boolean | 'full', room: Room): boolean {
  const before = core.refusedBytes.get(entry.id)
  if (stored === true) return true
  const full = stored === 'full'
  const why = full ? 'full' : 'refused'
  rest(core, entry.id, hash, why)
  if (full) room.full = true
  if (before?.hash === hash && before.why === why) return false
  const named = shownName(entry.name)
  trouble(core, full ? `No room on the account for ${named}` : `The account would not take ${named}`)
  return false
}
export function waitsForBytes(core: Core, space: SpaceState, one: Outboxed): boolean {
  return (
    one.record.t === 'op' &&
    !one.record.sent &&
    core.refusedBytes.has(one.record.op.id) &&
    waitingCreate(space, one.record.op.id)
  )
}
export const madeBy = (op: Op) => op.t === 'create' || op.t === 'mkdir'
function waitingCreate(space: SpaceState, id: string): boolean {
  return space.outbox.some(({ record }) => record.t === 'op' && madeBy(record.op) && record.op.id === id)
}
export async function claimed(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  path: string,
  text = '',
): Promise<boolean> {
  if (holdsDocument(entry.kind)) {
    const doc = await core.doc(entry.id)
    if (!doc || unixLines(doc.text()) !== unixLines(text)) return false
    await project(core, space, entry, doc)
    return entry.local_path !== ''
  }
  const here = await readBytes(core, space, path)
  if (!here || typeof here === 'string' || here.hash !== entry.file_key) return false
  space.put(entry, { local_path: path, written_hash: here.hash, size: here.bytes.byteLength })
  space.changed()
  await core.commit()
  return true
}
async function readOnlyHere(core: Core, space: SpaceState, entry: EntryRow, was: Read): Promise<boolean> {
  const path = entry.local_path
  const went = await tookAway(core, space, entry, was)
  if (went) readOnlyMoved(core, path)
  return went
}
function holdFile(core: Core, entry: EntryRow, mine: string, at = core.world.now()): Promise<void> {
  core.holdBlob(entry.id, { t: 'blob', mine, theirs: entry.file_key ?? '', at })
  return core.commit()
}
