import { OPS_BATCH, type CreateOp, type Op } from '@orden/sync-core'
import type { Core, Holding, Refusal } from './core'
import { shownName } from '../../platform/src/api'
import { readFine, readOnlyMoved, readRefused, saidUnsynced, trouble } from './project'
import { shapeOf } from './kinds'
import { againstBytes, outgoingBytes } from './records'
import type { Outboxed, SpaceState } from './places'
import { put, type Change, type EntryRow } from './store'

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
  write(path: string, bytes: Uint8Array): Promise<void>
  size?(path: string): Promise<number | null>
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
  entry: EntryRow,
): Promise<{ bytes: Uint8Array; hash: string } | 'large' | 'unread' | null> {
  const blobs = core.world.blobs
  if (!blobs || !entry.local_path) return null
  const full = core.world.join(space.row.root, entry.local_path)
  if (((await blobs.size?.(full)) ?? 0) > LARGEST) return 'large'
  const bytes = await blobs.read(full)
  if (!bytes) return (await core.world.disk.exists(full)) ? 'unread' : null
  if (bytes.byteLength > LARGEST) return 'large'
  return { bytes, hash: await blobs.hash(bytes) }
}
function stampLanded(core: Core, entry: EntryRow): boolean {
  const stamp = core.stampWaiting.get(entry.id)
  if (!stamp) return false
  core.stampWaiting.delete(entry.id)
  entry.mtime = stamp.mtime
  return true
}
function cannotJudge(core: Core, entry: EntryRow, how: 'large' | 'unread'): void {
  if (how === 'large') saidUnsynced(core, entry)
  else readRefused(core, entry)
}
export async function fileMade(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
): Promise<{ hash: string; size: number } | null> {
  const read = await readBytes(core, space, entry)
  if (!read || typeof read === 'string') return null
  entry.file_key = null
  entry.written_hash = read.hash
  entry.size = read.bytes.byteLength
  return { hash: read.hash, size: read.bytes.byteLength }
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
export function goes(one: Outboxed, making: Making): boolean {
  return one.record.t === 'op' && (one.record.sent === true || !making.held.has(one.record.op.id))
}
export function nextOps(space: SpaceState, making: Making): Outboxed[] {
  const batch: Outboxed[] = []
  const sent = (one: Outboxed) => one.record.t === 'op' && one.record.sent === true
  const unanswered = space.outbox.some(sent)
  for (const one of space.outbox) {
    if (batch.length === OPS_BATCH) break
    if (!goes(one, making) || (unanswered && !sent(one))) continue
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
    if ((await core.world.disk.look(core.world.join(space.row.root, entry.local_path))).kind !== 'unread') continue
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
    .filter((one) => goes(one, making))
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
    const read = entry ? await readBytes(core, space, entry) : null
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
    if (op.hash !== read.hash) {
      op.hash = read.hash
      entry.written_hash = read.hash
      entry.size = read.bytes.byteLength
      one.row = { ...one.row, op: outgoingBytes(one.record) }
      await core.commit([put('outbox', one.row), put('entries', { ...entry })])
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
    if (await core.world.disk.exists(core.world.join(space.row.root, path))) lost.set(op.id, op.hash)
  }
  const kept = await keptOf(core, space, lost.values())
  for (const [id, hash] of lost) if (kept?.has(hash)) lost.delete(id)
  return lost
}
export async function settleFiles(core: Core, space: SpaceState, alive: () => boolean, room: Room): Promise<boolean> {
  const blobs = core.world.blobs
  if (!blobs || (core.world.there && !(await core.world.there(space)))) return true
  for (const entry of [...space.entries.values()]) {
    if (entry.kind !== 'file' || entry.seq === null) continue
    const heardGone = entry.deleted && entry.local_path !== '' && core.touched.has(entry.id)
    if (entry.deleted && !heardGone) continue
    if (core.isHeld(entry.id) || (!heardGone && !space.isLive(entry.id)) || space.leftAlone(entry.id)) continue
    if (waitingCreate(space, entry.id)) continue
    const path = entry.local_path || space.placeOf(entry.id)
    if (!path) continue
    const changedThere = entry.file_key !== null && entry.file_key !== entry.written_hash
    if (!core.touched.has(entry.id) && !changedThere && entry.local_path) continue
    core.touched.delete(entry.id)
    const here = entry.local_path ? await readBytes(core, space, entry) : null
    if (typeof here === 'string') {
      cannotJudge(core, entry, here)
      if (here === 'unread') core.touched.add(entry.id)
      continue
    }
    readFine(core, entry.id)
    const changedHere = here !== null && here.hash !== entry.written_hash
    if (heardGone && !changedHere) continue
    if (here?.hash === entry.file_key) {
      const stamped = stampLanded(core, entry)
      if (entry.written_hash !== here.hash || stamped) {
        await written(core, entry, here.hash, here.bytes)
      }
      continue
    }
    if (changedHere && space.row.role === 'read') {
      if (!(await readOnlyHere(core, space, entry))) continue
    } else if (changedHere && changedThere) {
      await core.commit(holdFile(core, entry, here.hash))
      continue
    } else if (changedHere) {
      core.touched.add(entry.id)
      if (stalled(room) || resting(core, entry.id, here.hash, room)) continue
      const there = await raised(core, space, entry, here, room, await keptOf(core, space, [here.hash]))
      if (!alive()) return false
      if (!there) continue
      const answer = await blobs.replace(space.id, entry.id, here.hash, entry.file_key ?? '')
      if (!alive()) return false
      if (answer === null) {
        room.unanswered.set(entry.id, here.hash)
        continue
      }
      core.touched.delete(entry.id)
      if ('ok' in answer) {
        core.refusedBytes.delete(entry.id)
        entry.file_key = here.hash
        stampLanded(core, entry)
        await written(core, entry, here.hash, here.bytes)
        if (heardGone) core.touched.add(entry.id)
      } else if ('moved' in answer) {
        entry.file_key = answer.moved.hash
        await core.commit(holdFile(core, entry, here.hash, answer.moved.at))
      } else if ('lost' in answer) {
        core.touched.add(entry.id)
        room.unanswered.set(entry.id, here.hash)
      } else if ('gone' in answer && heardGone) {
        core.touched.add(entry.id)
        rest(core, entry.id, here.hash, 'refused')
      }
      if (!('refused' in answer)) continue
      if (!(await readOnlyHere(core, space, entry))) continue
    }
    if (changedThere || !entry.local_path) {
      const full = core.world.join(space.row.root, path)
      if (!entry.local_path) {
        const holder = space.at(path)
        if (holder && holder !== entry) continue
        if (await core.world.disk.exists(full)) {
          await claimed(core, space, entry, path)
          continue
        }
      }
      const coming = entry.file_key ?? ''
      if (stalled(room) || resting(core, entry.id, coming, room)) continue
      const bytes = await blobs.down(space.id, entry.id)
      if (!alive()) return false
      if (bytes === null) {
        room.unanswered.set(entry.id, coming)
        continue
      }
      core.refusedBytes.delete(entry.id)
      if (bytes === 'gone') continue
      if (entry.local_path) {
        const meanwhile = await readBytes(core, space, entry)
        if (typeof meanwhile === 'string') {
          core.touched.add(entry.id)
          continue
        }
        if (meanwhile !== null && meanwhile.hash !== (here?.hash ?? entry.written_hash)) {
          await core.commit(holdFile(core, entry, meanwhile.hash))
          continue
        }
      } else if (await core.world.disk.exists(full)) {
        await claimed(core, space, entry, path)
        continue
      }
      try {
        await core.world.disk.mkdir(core.world.join(space.row.root, folderPath(path)))
        await blobs.write(full, bytes)
      } catch {
        continue
      }
      entry.local_path = path
      entry.file_key = await blobs.hash(bytes)
      await written(core, entry, entry.file_key, bytes)
      space.changed()
    }
  }
  return true
}
export async function recoverLost(core: Core, space: SpaceState, alive: () => boolean, room: Room): Promise<boolean> {
  const blobs = core.world.blobs
  if (!blobs?.have || core.world.now() - space.lostCheckedAt < LOST_EVERY) return true
  if (core.world.there && !(await core.world.there(space))) return true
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
      !space.leftAlone(entry.id) &&
      !core.isHeld(entry.id),
  )
  for (let from = 0; from < inStep.length; from += ASKED_AT_ONCE) {
    const batch = inStep.slice(from, from + ASKED_AT_ONCE)
    const kept = await blobs.have(space.id, [...new Set(batch.map((entry) => entry.file_key ?? ''))])
    if (!alive()) return false
    if (kept === null) return true
    for (const entry of batch) {
      if (entry.file_key === null || kept.has(entry.file_key)) continue
      const here = await readBytes(core, space, entry)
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
function waitingCreate(space: SpaceState, id: string): boolean {
  return space.outbox.some((one) => one.record.t === 'op' && one.record.op.t === 'create' && one.record.op.id === id)
}
export async function claimed(core: Core, space: SpaceState, entry: EntryRow, path: string): Promise<boolean> {
  entry.local_path = path
  const here = await readBytes(core, space, entry)
  if (!here || typeof here === 'string' || here.hash !== entry.file_key) {
    entry.local_path = ''
    return false
  }
  space.changed()
  await written(core, entry, here.hash, here.bytes)
  return true
}
async function written(core: Core, entry: EntryRow, hash: string, bytes: Uint8Array) {
  entry.written_hash = hash
  entry.size = bytes.byteLength
  await core.commit([put('entries', { ...entry })])
}
function folderPath(path: string): string {
  const at = path.lastIndexOf('/')
  return at < 0 ? '' : path.slice(0, at)
}
async function readOnlyHere(core: Core, space: SpaceState, entry: EntryRow): Promise<boolean> {
  const path = entry.local_path
  try {
    const full = core.world.join(space.row.root, path)
    await core.world.disk.remove(full, await core.world.disk.look(full))
  } catch {
    core.touched.add(entry.id)
    return false
  }
  entry.local_path = ''
  await core.commit([put('entries', { ...entry })])
  readOnlyMoved(core, path)
  return true
}
function holdFile(core: Core, entry: EntryRow, mine: string, at = core.world.now()): Change[] {
  const against = { t: 'blob', mine, theirs: entry.file_key ?? '', at } as const
  const holding: Holding = {
    row: {
      id: entry.id,
      remote: againstBytes(against),
      remote_sv: new Uint8Array(),
      device: core.by.get(entry.id) ?? null,
      at: core.world.now(),
    },
    against,
  }
  return [...core.holdChanges(holding), put('entries', { ...entry })]
}
