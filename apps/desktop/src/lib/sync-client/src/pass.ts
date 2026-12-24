import { rowName, shownName } from '../../platform/src/api'
import {
  bringMade,
  holdUnread,
  goes,
  lostBytes,
  madeBy,
  type Making,
  nextOps,
  recoverLost,
  restUnanswered,
  type Room,
  settleFiles,
  still,
} from './files'
import {
  actedOn,
  emptiedGone,
  foldedInto,
  heldBeside,
  lastPlaced,
  madeApart,
  numberedApart,
  ownFolders,
} from './folded'
import {
  coalesce,
  feedPageOf,
  opsResponseOf,
  PULL_BATCH,
  pullResponseOf,
  MOST_UPDATE_BYTES,
  PUSH_BATCH,
  PUSH_BYTES,
  pushResponseOf,
  type DocRefusal,
  type EntryKind,
  type FeedItem,
  type Op,
  type PullDoc,
  type PushDoc,
} from '@orden/sync-core'
import * as Y from 'yjs'
import { Core } from './core'
import type { Doc } from './docs'
import { MINE } from './docs'
import { foldedOut, foldIn, owedFolded } from './ingest'
import { fileOfUpdates, holdsDocument, judge, shapeOf, turn, unixLines } from './kinds'
import { deleted, dropUnmade, makes, type Ready, readied, unstackedNames } from './create'
import { wordsThere } from './early'
import { hiddenPath, type Outboxed, settle, type SpaceState } from './places'
import { keptHere, listedOnly } from './keeping'
import { notWritten, project, setAside, staysHere, trouble } from './project'
import { type OpRecord, withBase } from './records'
import { isOwnFile as carriedOwn, withBlocksOf as withTasksOf } from '@orden/sync-core'
import { keepLosers, loserKeptHere, rejoin } from './rejoin'
import type { EntryRow } from './store'
import { FULL, Refused } from './transport'
import { ChangedSince } from './world'

export interface Passed extends Room {
  pulled: number
  pushed: number
  finished: boolean
}
export const unpassed = (): Passed => ({ pulled: 0, pushed: 0, finished: false, full: false, unanswered: new Map() })
const EMPTY_SV = Y.encodeStateVector(new Y.Doc())
const ROUNDS = 4
export async function pass(core: Core, space: SpaceState): Promise<Passed> {
  const life = core.life
  const alive = () => core.life === life
  const passed = unpassed()
  core.flush()
  unstackedNames(core, space)
  await core.commit()
  if (!alive()) return passed
  if (!(await sendKeeps(core, space, alive, passed))) return passed
  if (!(await sendOps(core, space, alive, passed))) return passed
  if (!(await readFeed(core, space, alive))) return passed
  const unsettled = await settleDisk(core, space, true).then(
    () => null,
    (error: unknown) => ({ error }),
  )
  if (!alive()) return passed
  if (!(await settleFiles(core, space, alive, passed))) return passed
  if (!(await recoverLost(core, space, alive, passed))) return passed
  await owedFolded(core, space, true)
  await core.commit()
  if (!alive()) return passed
  for (let round = 0; round < ROUNDS; round += 1) {
    const pulled = await pullDocs(core, space, alive)
    if (pulled === null) return passed
    passed.pulled += pulled
    if (!pulled) break
  }
  await mergeDays(core, space)
  if (!alive()) return passed
  const pushed = await pushDocs(core, space, alive)
  if (pushed === null) return passed
  passed.pushed = pushed
  restUnanswered(core, space, passed)
  await owedFolded(core, space, false)
  await core.commit()
  if (unsettled) throw unsettled.error
  passed.finished = !passed.unanswered.size
  return passed
}
async function ask(core: Core, space: SpaceState, route: Parameters<Core['world']['account']['ask']>[0], body: object) {
  return await core.world.account.ask(route, body, space.id)
}
async function sendKeeps(
  core: Core,
  space: SpaceState,
  alive: () => boolean,
  room: { full: boolean },
): Promise<boolean> {
  for (const one of [...space.outbox]) {
    if (one.record.t !== 'keep') continue
    try {
      const reply = await ask(core, space, 'keep', one.record.keep)
      if (!alive() || reply === null) return false
    } catch (error) {
      if (error instanceof Refused && error.status === FULL) {
        room.full = true
        return alive()
      }
      if (!(error instanceof Refused) || !error.told || error.status === 401) throw error
      if (!(await loserKeptHere(space, one.record))) continue
      if (!alive()) return false
    }
    space.outbox = space.outbox.filter((other) => other !== one)
    await core.commit()
  }
  return alive()
}
async function sendOps(core: Core, space: SpaceState, alive: () => boolean, room: Room): Promise<boolean> {
  const making: Making = { ready: new Set(), held: new Set(), looked: new Set() }
  for (let round = 0; round < 1000; round += 1) {
    if (!(await bringMade(core, space, alive, room, making))) return false
    await holdUnread(core, space, making)
    if (!space.outbox.some((one) => goes(space, one, making))) return true
    const waiting = space.outbox.filter((one) => one.record.t === 'op' && !one.record.sent)
    const folded = fitted(
      space,
      numberedApart(
        space,
        ownFolders(
          space,
          coalesce(
            waiting.flatMap((one) => (one.record.t === 'op' ? [one.record.op] : [])),
            (id) => space.entries.get(id)?.deleted === true,
          ),
        ),
      ),
    )
    const kept = new Map(folded.map((op) => [op.op, op]))
    const queue: Outboxed[] = []
    for (const one of space.outbox) {
      if (one.record.t !== 'op' || one.record.sent) {
        queue.push(one)
        continue
      }
      const op = kept.get(one.record.op.op)
      if (!op) continue
      space.reword(one, withBase({ t: 'op', op }, one.record.base))
      queue.push(one)
    }
    space.outbox = queue
    unmade(core, space, waiting, folded)
    const next = nextOps(space, making)
    const bases = new Map<string, { base?: string; hash?: string }>()
    for (const { record } of next) {
      const op = record.t === 'op' ? record.op : null
      if (op?.t !== 'create' || op.mergeable || op.hash !== undefined || !shapeOf(op.kind)) continue
      const base = (await core.doc(op.id))?.text()
      if (base) bases.set(op.op, { base, hash: await core.world.digest(base) })
    }
    const batch = next.filter((one) => space.outbox.includes(one))
    for (const one of batch) {
      if (one.record.t !== 'op') continue
      const { op } = one.record
      const { base = one.record.base, hash } = bases.get(op.op) ?? {}
      const named = op.t === 'create' && hash !== undefined ? { ...op, hash } : op
      space.reword(one, withBase({ t: 'op', op: named, sent: true }, base))
    }
    space.changed()
    await core.commit(true)
    if (!alive()) return false
    if (!batch.length) continue
    const sent = batch.flatMap((one) => (one.record.t === 'op' ? [one.record.op] : []))
    let reply: unknown
    try {
      reply = await ask(core, space, 'ops', { ops: sent })
    } catch (error) {
      if (!(error instanceof Refused) || !unplaced(space, batch, error)) throw error
      await core.commit()
      continue
    }
    if (!alive() || reply === null) return false
    const answer = opsResponseOf(reply)
    if (!answer) throw new Error('the account answered the ops with something else')
    const gone = new Set(answer.results.flatMap((one) => ('refused' in one && one.refused === 'gone' ? [one.op] : [])))
    const refusedGone = sent.filter((op) => gone.has(op.op))
    const lost = await lostBytes(core, space, refusedGone)
    const ready = new Map<string, Ready | null>()
    for (const op of refusedGone) if (makesAnew(op)) ready.set(op.op, await readiedAnew(core, space, op))
    const unread: { one: Outboxed; op: Op & { t: 'delete' } }[] = []
    const restored = new Set<Outboxed>()
    let byOp = opsOf(space)
    const apart = new Set<string | null>()
    const last = lastPlaced(sent)
    const again = (one: Outboxed, record: OpRecord) =>
      space.reword(one, withBase(record, one.record.t === 'op' ? one.record.base : undefined), record.op.op)
    const answered = new Set<Outboxed>()
    const leave = () => {
      if (!answered.size) return
      space.outbox = space.outbox.filter((other) => !answered.has(other))
      answered.clear()
    }
    for (const result of answer.results) {
      const one = byOp.get(result.op)
      if (one?.record.t !== 'op') continue
      const op = one.record.op
      byOp.delete(result.op)
      const hash = op.t === 'create' && 'refused' in result ? lost.get(op.id) : undefined
      if (hash !== undefined) {
        again(one, { t: 'op', op: { ...op, op: core.nextId('o'), seen: space.row.cursor } })
        making.held.add(op.id)
        room.unanswered.set(op.id, hash)
        continue
      }
      if ('refused' in result && result.refused === 'role' && madeBy(op)) {
        again(one, { t: 'op', op: { ...op, op: core.nextId('o') } })
        making.held.add(op.id)
        staysHere(core, space.entries.get(op.id))
        continue
      }
      if ('refused' in result && result.refused === 'edited' && op.t === 'delete' && op.seen < one.row.seen) {
        unread.push({ one, op })
        continue
      }
      if (unread.length && op.t === 'restore' && 'ok' in result) {
        space.answered(op, result)
        restored.add(one)
        continue
      }
      const within = 'parent' in op && apart.has(op.parent)
      const folds = op.t === 'mkdir' || (op.t === 'create' && !shapeOf(op.kind))
      const acted = folds ? actedOn(space, op.id) : undefined
      if ('merged' in result && (within || acted || heldBeside(space, op, space.entries.get(result.merged)))) {
        apart.add(op.id)
        again(one, madeApart(op, core.nextId('o'), space.row.cursor))
        continue
      }
      if (within && 'ok' in result && last.has(op.op)) {
        space.answered(op, result)
        const move: Op = { op: core.nextId('o'), t: 'move', id: op.id, parent: op.parent, seen: space.row.cursor }
        again(one, { t: 'op', op: move })
        continue
      }
      answered.add(one)
      if (op.t === 'create') core.refusedBytes.delete(op.id)
      if ('merged' in result || 'refused' in result) leave()
      if ('merged' in result && folds) {
        foldedInto(space, op.id, result.merged)
        byOp = opsOf(space)
        continue
      }
      if ('merged' in result && op.t === 'create') {
        if (deleting(space, op.id)) continue
        const base = one.record.base
        const create = op.mergeable || base === undefined ? op : { ...op, mergeable: { text: base } }
        core.queue(space, { t: 'merge', merge: { mine: op.id, into: result.merged, create } })
        continue
      }
      if ('refused' in result) {
        refused(core, space, op, result.refused, ready.get(op.op) ?? null, one.record.base)
        byOp = opsOf(space)
        continue
      }
      space.answered(op, result)
    }
    leave()
    space.changed()
    await core.commit()
    if (!alive()) return false
    for (const { one, op } of unread) if (!(await deletedAsRead(core, space, one, op, alive))) return false
    if (!restored.size) continue
    space.outbox = space.outbox.filter((other) => !restored.has(other))
    space.changed()
    await core.commit()
  }
  return true
}
async function deletedAsRead(
  core: Core,
  space: SpaceState,
  sent: Outboxed,
  op: Op & { t: 'delete' },
  alive: () => boolean,
): Promise<boolean> {
  const { seen } = sent.row
  const inside = (id: string) => [...space.entries.values()].filter((one) => one.parent === id && !one.deleted)
  const under = (one: EntryRow): EntryRow[] => [one, ...inside(one.id).flatMap(under)]
  const top = () => [...space.entries.values()].filter((one) => one.id === op.id)
  const documents = top()
    .flatMap(under)
    .filter((entry) => entry.written_hash && shapeOf(entry.kind))
    .map((entry) => ({ entry, item: { epoch: core.epochs.get(entry.id) ?? 1 } }))
  const words = await wordsThere(core, space, documents, alive)
  if (!words || !alive()) return false
  if (!space.outbox.includes(sent)) return true
  const went = new Set([...space.gone.values()].flatMap((one) => [...one.paths.keys()]))
  const had = (one: EntryRow) =>
    listedOnly(core, space, one)
      ? one.seq !== null && one.seq <= seen
      : !!one.written_hash && (words.get(one.id) ?? one.file_key) === one.written_hash
  const hers = (one: EntryRow): boolean =>
    !one.local_path && (one.kind === 'folder' ? went.has(one.id) && inside(one.id).every(hers) : had(one))
  const parts = (one: EntryRow): string[] => (hers(one) ? [one.id] : inside(one.id).flatMap(parts))
  const goes = top().flatMap(parts)
  if (goes.includes(op.id)) {
    const next = core.nextId('o')
    space.reword(sent, { t: 'op', op: { ...op, op: next, seen } }, next)
  } else {
    space.outbox = space.outbox.filter((other) => other !== sent)
    for (const id of goes) deleted(core, space, id, seen, 'person')
    refused(core, space, op, 'edited', null)
  }
  space.changed()
  await core.commit()
  return alive()
}
function deleting(space: SpaceState, id: string): boolean {
  return space.outbox.some(({ record }) => record.t === 'op' && record.op.t === 'delete' && record.op.id === id)
}
export function handing(space: SpaceState, id: string): Outboxed | undefined {
  return space.outbox.find(({ record }) => record.t === 'merge' && record.merge.mine === id)
}
function remaking(space: SpaceState, id: string): boolean {
  return space.outbox.some(({ record }) => record.t === 'op' && record.op.t === 'create' && record.op.id === id)
}
function handedOn(space: SpaceState, mine: string, into: string): void {
  for (const one of space.outbox) {
    if (one.record.t !== 'op' || one.record.op.id !== mine || !follows(one.record.op)) continue
    space.reword(one, { ...one.record, op: { ...one.record.op, id: into } })
  }
}
const follows = (op: Op) => op.t !== 'create' && op.t !== 'mkdir' && op.t !== 'delete'
const carried = (op: Op) => op.t === 'rename' || op.t === 'move' || op.t === 'place' || op.t === 'meta'
function opsOf(space: SpaceState): Map<string, Outboxed> {
  const out = new Map<string, Outboxed>()
  for (const one of space.outbox) {
    if (one.record.t === 'op' && !out.has(one.record.op.op)) out.set(one.record.op.op, one)
  }
  return out
}
function fitted(space: SpaceState, ops: Op[]): Op[] {
  const { on, describes } = space.ordering
  if (on && describes) return ops
  return ops.flatMap((op): Op[] => {
    if (op.t === 'meta') return describes ? [op] : []
    if (on) return [op]
    if (op.t === 'place') return []
    if ((op.t === 'move' || op.t === 'mkdir' || op.t === 'create') && op.pos !== undefined) {
      const bare = { ...op }
      delete bare.pos
      return [bare]
    }
    return [op]
  })
}
function unplaced(space: SpaceState, batch: readonly Outboxed[], error: Refused) {
  if (error.status !== 400) return false
  const placing = (op: Op) =>
    op.t === 'place' || ((op.t === 'move' || op.t === 'mkdir' || op.t === 'create') && op.pos !== undefined)
  const ops = batch.flatMap((one) => (one.record.t === 'op' ? [one.record.op] : []))
  const places = space.ordering.on && ops.some(placing)
  const describes = space.ordering.describes && ops.some((op) => op.t === 'meta')
  if (!places && !describes) return false
  if (places) space.ordering.on = false
  if (describes) space.ordering.describes = false
  space.reordered()
  for (const one of batch) {
    if (one.record.t === 'op') space.reword(one, withBase({ t: 'op', op: one.record.op }, one.record.base))
  }
  space.changed()
  return true
}
function unmade(core: Core, space: SpaceState, waiting: readonly Outboxed[], folded: readonly Op[]): void {
  const left = new Set(folded.map((op) => op.id))
  const ids = waiting.flatMap(({ record }) =>
    record.t === 'op' && (record.op.t === 'create' || record.op.t === 'mkdir') && !left.has(record.op.id)
      ? [record.op.id]
      : [],
  )
  dropUnmade(core, space, ids)
}
export function refused(core: Core, space: SpaceState, op: Op, why: string, ready: Ready | null, base?: string): void {
  const again = (next: Op) => core.queue(space, withBase({ t: 'op', op: next }, base))
  if (op.t === 'delete' && why === 'edited') {
    const entry = space.entries.get(op.id)
    if (entry) {
      const name = rowName(entry.name, entry.kind === 'folder')
      core.events.resurrected?.({ id: op.id, name, device: core.by.get(op.id) ?? '' })
    }
    return
  }
  const held = why === 'gone' ? handing(space, op.id) : undefined
  if (held?.record.t === 'merge') {
    if (!follows(op)) return
    const { merge } = held.record
    again({ ...op, op: core.nextId('o'), id: merge.into })
    if (carried(op)) space.reword(held, { t: 'merge', merge: { ...merge, after: [...(merge.after ?? []), op] } })
    return
  }
  if (why === 'gone' && carried(op) && remaking(space, op.id)) again({ ...op, op: core.nextId('o') })
  else if (why === 'gone' && makesAnew(op)) madeAnew(core, space, op, ready)
  else if (why === 'gone' && op.t === 'create') {
    again({ ...op, op: core.nextId('o'), parent: null, seen: space.row.cursor })
  }
}
const makesAnew = (op: Op) => op.t === 'restore' || (op.t === 'create' && op.parent === null)
export async function readiedAnew(core: Core, space: SpaceState, op: Op): Promise<Ready | null> {
  const entry = space.entries.get(op.id)
  if (!entry?.local_path || (op.t !== 'restore' && entry.seq !== null)) return null
  if (hiddenPath(entry.local_path)) await settleDisk(core, space, true)
  const { local_path: path, kind } = entry
  let text: string | undefined
  if (holdsDocument(kind)) {
    await foldIn(core, space, entry)
    await core.doc(op.id)
    const seen = await space.disk.look(space.full(path))
    if (seen.kind !== 'text') return null
    text = (core.isHeld(op.id) ? null : await core.written(op.id)) ?? seen.text
  }
  return await readied(core, space, {
    path,
    folder: kind === 'folder',
    kind: kind as EntryKind,
    ...(op.t === 'restore' ? { id: op.id } : {}),
    ...(text === undefined ? {} : { text }),
  })
}
export function madeAnew(core: Core, space: SpaceState, op: Op, ready: Ready | null): void {
  if (!ready || space.entries.get(op.id)?.local_path !== ready.what.path) return
  const words = core.isHeld(op.id) ? undefined : core.docs.get(op.id)?.text()
  if (op.t !== 'restore') core.drop(space, op.id)
  space.changed()
  const id = makes(core, space, ready, words)
  refusals.get(core)?.delete(id)
  if (holdsDocument(ready.kind)) core.readsAgain(id)
}
export async function readFeed(
  core: Core,
  space: SpaceState,
  alive: () => boolean,
  heard?: (item: FeedItem) => void,
): Promise<boolean> {
  let since = core.filesHeard.has(space.id) ? space.row.cursor : 0
  for (let page = 0; page < 10_000; page += 1) {
    const reply = await ask(core, space, 'feed', { since })
    if (!alive() || reply === null) return false
    const read = feedPageOf(reply)
    if (!read) throw new Error('the account answered the feed with something else')
    if (read.device !== undefined) core.mine.add(read.device)
    const wanted = core.wanted(space.id)
    for (const said of read.items) {
      const item =
        read.owns && said.kind === 'url' && !said.deleted && said.own !== true ? { ...said, deleted: true } : said
      heard?.(item)
      space.unsure.delete(item.id)
      core.by.set(item.id, item.by)
      const had = space.entries.get(item.id)
      if (had && had.seq !== null && had.seq >= item.seq) {
        const newest = item.hash || null
        if (had.seq === item.seq && item.kind === 'file' && had.file_key !== newest)
          space.put(had, { file_key: newest })
        continue
      }
      const { id, kind, parent, name, deleted, seq, size, at } = item
      const heardNow = {
        ...{ kind, parent, name, deleted, seq },
        ...(kind === 'file' ? { file_key: item.hash || null } : {}),
        ...(core.world.lazy && shapeOf(kind) ? { size, mtime: at } : {}),
      }
      const unheard = { id, space_id: space.id, local_path: '', file_key: null, written_hash: null, mtime: null }
      if (had) space.put(had, heardNow)
      else space.add({ ...unheard, size: null, ...heardNow })
      space.heardPos(id, item.pos)
      space.heardMeta(id, item.meta)
      if (item.epoch !== undefined) core.epochs.set(item.id, item.epoch)
      if (shapeOf(item.kind) && item.docSeq !== undefined) {
        const pulled = core.numbers.get(item.id)?.pulled ?? -1
        if (item.docSeq > pulled || !core.hasDoc(item.id)) {
          wanted.set(item.id, { docSeq: item.docSeq, epoch: item.epoch ?? 1 })
        }
      }
    }
    const { ordering, keeping } = space
    const [on, describes, few] = [read.order === true, read.meta === true, read.index === true]
    if (ordering.on !== on || ordering.describes !== describes) {
      Object.assign(ordering, { on, describes })
      space.reordered()
    }
    if (keeping.on !== few) space.keeps(few ? { on: few } : { on: few, refused: false })
    space.says({ cursor: Math.max(space.row.cursor, read.cursor) })
    const whole = !read.more || read.cursor <= since
    since = read.cursor
    if (whole) {
      sure(space)
      core.heardFiles(space.id)
    }
    space.changed()
    await core.commit()
    if (!alive()) return false
    if (whole) return true
  }
  return true
}
function sure(space: SpaceState): void {
  for (const id of space.unsure) {
    const entry = space.entries.get(id)
    if (entry?.deleted) space.put(entry, { deleted: false })
  }
  space.unsure.clear()
}
export async function settleDisk(core: Core, space: SpaceState, sending = false) {
  if (!(await space.disk.here())) return
  const moved = await settle(space, {
    keeps: (id) =>
      core.hasPending(id) ||
      core.isHeld(id) ||
      (sending && core.touched.has(id) && space.entries.get(id)?.deleted === true),
    judged: async (entry) => {
      const heard = sending && entry.deleted
      const same = heard && !holdsDocument(entry.kind) ? await still(core, space, entry, entry.written_hash) : 'large'
      if (same !== 'large') return same
      const was = await space.disk.look(core.world.join(space.row.root, entry.local_path))
      if (heard && was.kind === 'text') {
        await foldedOut(core, space, entry)
        await core.commit()
      }
      return was
    },
    forget: (id) => core.forget(id),
    busy: (id) => core.inHand.has(id),
  })
  const wanted = space.paths()
  for (const entry of moved) {
    if (entry.local_path || !wanted.has(entry.id) || !holdsDocument(entry.kind) || core.isHeld(entry.id)) continue
    const doc = await core.doc(entry.id)
    if (doc) await project(core, space, entry, doc)
  }
  await core.commit()
  if (moved.length) core.events.placed?.({ moved: moved.length })
  if (space.emptied.size && (await space.disk.here())) await emptiedGone(space)
  await core.commit()
}
function pullable(core: Core, space: SpaceState, entry: EntryRow): boolean {
  if (!Core.isDocument(entry) || entry.seq === null || !space.isLive(entry.id)) return false
  if (space.foreign(entry.id)) return false
  if (core.isHeld(entry.id) || core.carried.has(entry.id) || core.hasPending(entry.id)) return false
  if (!keptHere(core, space, entry)) return false
  return core.wanted(space.id).has(entry.id) || !core.hasDoc(entry.id)
}
export async function pullNow(
  core: Core,
  space: SpaceState,
  ids: ReadonlySet<string>,
  alive: () => boolean,
): Promise<boolean> {
  for (let round = 0; round <= 2 * ids.size; round += 1) {
    const pulled = await pullDocs(core, space, alive, ids)
    if (pulled === null) return false
    if (!pulled) break
  }
  return true
}
async function cameBackUnsent(core: Core, space: SpaceState): Promise<void> {
  for (const id of [...core.binned.keys()]) {
    const entry = space.entries.get(id)
    const unsent = entry && space.isLive(id) ? await core.unbinned(id) : null
    if (entry && unsent && !entry.local_path) await project(core, space, entry, unsent)
  }
}
export async function unfiled(core: Core, space: SpaceState): Promise<void> {
  for (const entry of space.entries.values()) {
    if (entry.local_path || !Core.isDocument(entry) || !core.hasDoc(entry.id)) continue
    if (core.isHeld(entry.id) || !space.isLive(entry.id)) continue
    const doc = await core.doc(entry.id)
    if (doc) await project(core, space, entry, doc)
  }
}
async function pullDocs(
  core: Core,
  space: SpaceState,
  alive: () => boolean,
  only?: ReadonlySet<string>,
): Promise<number | null> {
  if (!(await space.disk.here())) return 0
  await cameBackUnsent(core, space)
  await unfiled(core, space)
  await core.commit()
  const due = [...space.entries.values()].filter(
    (entry) => (!only || only.has(entry.id)) && pullable(core, space, entry),
  )
  if (!due.length) return 0
  const wanted = core.wanted(space.id)
  let brought = 0
  for (let at = 0; at < due.length; at += PULL_BATCH) {
    const batch = due.slice(at, at + PULL_BATCH)
    const asking: PullDoc[] = []
    const asked = new Map<string, Doc | null>()
    const anew = new Map<string, number>()
    for (const entry of batch) {
      const doc = await core.doc(entry.id)
      const want = wanted.get(entry.id)?.epoch
      if (doc && want !== undefined && want !== doc.epoch) anew.set(entry.id, want)
      const epoch = anew.get(entry.id) ?? doc?.epoch ?? want ?? 1
      asked.set(entry.id, doc)
      asking.push({
        id: entry.id,
        epoch,
        sv: doc && !anew.has(entry.id) ? doc.confirmedSv() : EMPTY_SV,
      })
    }
    const reply = await ask(core, space, 'pull', { docs: asking, part: true })
    if (!alive() || reply === null) return null
    const answer = pullResponseOf(reply)
    if (!answer) throw new Error('the account answered the pull with something else')
    const filing: Promise<void>[] = []
    for (const one of answer.docs) {
      const entry = space.entries.get(one.id)
      if (!entry) continue
      if (core.hasPending(one.id) || core.isHeld(one.id) || core.carried.has(one.id)) continue
      if ('refused' in one) continue
      const shape = shapeOf(entry.kind) ?? 'words'
      let doc = await core.doc(one.id)
      if (doc !== (asked.get(one.id) ?? null) || !space.isLive(one.id)) continue
      if ('epoch' in one) {
        const again = anew.get(one.id) === one.epoch
        wanted.set(one.id, { docSeq: wanted.get(one.id)?.docSeq ?? 0, epoch: one.epoch })
        if (!again) brought += 1
        continue
      }
      const epoch = anew.get(one.id)
      const docSeq = wanted.get(one.id)?.docSeq ?? 0
      if (doc && epoch !== undefined) {
        doc.restart(one.update, one.seq, epoch, core.freshClient())
        doc.pulledTo(docSeq)
      } else {
        doc ??= core.made(one.id, shape, wanted.get(one.id)?.epoch ?? 1)
        doc.took(one.update, one.seq)
        doc.pulledTo(Math.max(doc.pulled, docSeq))
      }
      wanted.delete(one.id)
      const pulled = doc
      const files = async () => {
        try {
          if (entry.local_path) await foldIn(core, space, entry)
          if (!core.isHeld(entry.id)) await project(core, space, entry, pulled)
        } catch (error) {
          notWritten(core, entry, error)
        }
        brought += 1
      }
      filing.push(files())
    }
    await Promise.all(filing)
    await core.commit()
    if (!alive()) return null
  }
  return brought
}
async function mergeDays(core: Core, space: SpaceState) {
  for (const one of [...space.outbox]) {
    if (one.record.t !== 'merge') continue
    const { mine, into, create, after } = one.record.merge
    const ours = await core.doc(mine)
    const done = () => (space.outbox = space.outbox.filter((other) => other !== one))
    if (!ours) {
      done()
      await core.commit()
      continue
    }
    const target = space.entries.get(into)
    if (target?.deleted) {
      const plain: Op = { ...create, op: core.nextId('o'), seen: space.row.cursor }
      delete (plain as { mergeable?: unknown }).mergeable
      core.queue(space, withBase({ t: 'op', op: plain }, create.mergeable?.text))
      for (const op of after ?? []) core.queue(space, { t: 'op', op: { ...op, op: core.nextId('o'), id: mine } })
      done()
      await core.commit()
      continue
    }
    const theirs = await core.doc(into)
    if (!theirs || !target || core.hasPending(into) || core.isHeld(into)) continue
    if (core.pinned.has(mine) || !(await offDisk(core, space, mine))) continue
    if (core.pinned.has(mine) || !core.current(ours) || !core.current(theirs) || core.isHeld(into)) continue
    const words = ours.text()
    done()
    core.drop(space, mine)
    handedOn(space, mine, into)
    const base = create.mergeable?.text ?? ''
    const remote = theirs.text()
    if (target.parent === null && carriedOwn(target.name)) {
      const resolution = withTasksOf(remote, words)
      theirs.write((live) => turn(theirs.shape, live, remote, resolution, MINE))
      theirs.flush()
    } else {
      const times = { local: ours.pendingAt, remote: theirs.pendingAt }
      const judged = judge(theirs.shape, base, words, remote, times)
      core.met(theirs.shape, { id: into, base, local: words, remote, times }, judged)
      if (judged.resolution === null) {
        const conflict = { t: 'merge', base, local: words, from: mine } as const
        core.hold(theirs, conflict, core.by.get(into) ?? null)
      } else {
        const resolution = judged.resolution
        keepLosers(core, space, into, judged.lost, words, remote)
        theirs.write((live) => turn(theirs.shape, live, remote, resolution, MINE))
        theirs.flush()
      }
    }
    space.changed()
    if (!core.isHeld(into)) await project(core, space, target, theirs)
    await core.commit()
  }
}
async function offDisk(core: Core, space: SpaceState, mine: string): Promise<boolean> {
  const entry = space.entries.get(mine)
  if (!entry?.local_path) return true
  const path = entry.local_path
  const full = core.world.join(space.row.root, path)
  const seen = await space.disk.look(full)
  if (seen.kind !== 'text') return seen.kind === 'gone'
  if ((await core.world.digest(unixLines(seen.text))) !== entry.written_hash || entry.local_path !== path) return false
  try {
    return await space.leaves(entry, (disk) => disk.remove(full, seen))
  } catch (error) {
    if (error instanceof ChangedSince) return false
    throw error
  }
}
function pushable(core: Core, entry: EntryRow): boolean {
  if (!Core.isDocument(entry) || entry.seq === null) return false
  if (core.isHeld(entry.id) || core.carried.has(entry.id) || resting(core, entry.id)) return false
  return core.hasPending(entry.id)
}
interface Refusal {
  why: DocRefusal
  times: number
  until: number
}
const AGAIN = 2_000
const LONGEST = 30 * 60_000
const refusals = new WeakMap<Core, Map<string, Refusal>>()
function refusalsOf(core: Core): Map<string, Refusal> {
  let held = refusals.get(core)
  if (!held) {
    held = new Map()
    refusals.set(core, held)
  }
  return held
}
export function resting(core: Core, id: string): boolean {
  const one = refusals.get(core)?.get(id)
  return one !== undefined && one.until > core.world.now()
}
function refusedAgain(core: Core, entry: EntryRow, why: DocRefusal): void {
  const held = refusalsOf(core)
  const before = held.get(entry.id)
  const one: Refusal = before?.why === why ? before : { why, times: 0, until: 0 }
  one.times += 1
  one.until = core.world.now() + Math.min(AGAIN * 4 ** (one.times - 1), LONGEST)
  held.set(entry.id, one)
  if (why === 'large' && one.times === 1) trouble(core, `${shownName(entry.name)} is too large to sync`)
}
async function pushDocs(core: Core, space: SpaceState, alive: () => boolean): Promise<number | null> {
  const due = [...space.entries.values()].filter((entry) => pushable(core, entry))
  let pushed = 0
  let at = 0
  while (at < due.length) {
    const going: PushDoc[] = []
    const docs = new Map<string, Doc>()
    let bytes = 0
    while (at < due.length && going.length < PUSH_BATCH) {
      const entry = due[at]
      const doc = entry ? await core.doc(entry.id) : null
      if (!doc) {
        at += 1
        continue
      }
      doc.flush()
      const out = doc.outgoing(() => core.nextId('p'))
      if (!out) {
        at += 1
        continue
      }
      if (out.update.byteLength > MOST_UPDATE_BYTES) {
        at += 1
        doc.land()
        if (entry) refusedAgain(core, entry, 'large')
        continue
      }
      if (going.length && bytes + out.update.byteLength > PUSH_BYTES) break
      at += 1
      bytes += out.update.byteLength
      docs.set(doc.id, doc)
      going.push({
        id: doc.id,
        push: out.push,
        epoch: doc.epoch,
        seq: doc.seq,
        base: doc.confirmedSv(),
        update: out.update,
        at: doc.pendingAt,
      })
    }
    await core.commit()
    if (!going.length) continue
    if (!alive()) return null
    const reply = await ask(core, space, 'push', { docs: going })
    if (!alive() || reply === null) return null
    const answer = pushResponseOf(reply)
    if (!answer) throw new Error('the account answered the push with something else')
    for (const one of answer.docs) {
      const doc = docs.get(one.id)
      const entry = space.entries.get(one.id)
      if (!doc || !entry || !core.current(doc)) continue
      if ('refused' in one && one.refused === 'role') {
        doc.land()
        await readOnly(core, space, entry, doc)
        continue
      }
      if ('refused' in one) {
        doc.land()
        refusedAgain(core, entry, one.refused)
        if (one.refused === 'gone' && entry.deleted) {
          const restore: Op = { op: core.nextId('o'), t: 'restore', id: one.id, seen: space.row.cursor }
          core.queue(space, { t: 'op', op: restore })
        }
        continue
      }
      refusals.get(core)?.delete(one.id)
      if ('ok' in one) {
        doc.confirmFlight(one.seq)
        pushed += 1
      } else if ('moved' in one) {
        doc.land()
        if (!core.isHeld(one.id)) {
          const by = core.by.get(one.id) ?? null
          const met = await rejoin(core, space, doc, one.moved, one.seq, one.at, by)
          if (met === 'joined') await project(core, space, entry, doc)
        }
      } else {
        doc.land()
        await newEpoch(core, space, entry, doc, one.epoch)
      }
    }
    await core.commit()
    if (!alive()) return null
  }
  return pushed
}
export async function readOnly(core: Core, space: SpaceState, entry: EntryRow, doc: Doc): Promise<void> {
  await space.placing([entry.id], async (act) => {
    if (core.inHand.has(entry.id)) return
    const at = space.belongsAt(entry)
    const local = doc.text()
    const kept = at && local !== doc.confirmedText() ? await space.disk.keep(space.full(at), local) : null
    if (!core.current(doc)) return
    if (!doc.letPendingGo(core.freshClient(), kept)) {
      refusedAgain(core, entry, 'role')
      return
    }
    refusals.get(core)?.delete(entry.id)
    if (kept?.text.trim() && entry.local_path) await setAside(core, space, entry, kept, doc.text(), act)
  })
  await project(core, space, entry, doc)
}
async function newEpoch(core: Core, space: SpaceState, entry: EntryRow, doc: Doc, epoch: number): Promise<void> {
  const reply = await ask(core, space, 'pull', {
    docs: [{ id: doc.id, epoch, sv: EMPTY_SV }],
    part: true,
  })
  const answer = reply === null ? null : pullResponseOf(reply)
  const whole = answer?.docs.find((one) => one.id === doc.id)
  if (!whole || !('update' in whole)) return
  const remote = fileOfUpdates(doc.shape, whole.update)
  const base = doc.baseAgainst(remote)
  const local = doc.text()
  doc.restart(whole.update, whole.seq, epoch, core.freshClient())
  if (local === remote || local === base) {
    await project(core, space, entry, doc)
    return
  }
  const times = { local: doc.pendingAt, remote: core.world.now() }
  const judged = judge(doc.shape, base, local, remote, times)
  core.met(doc.shape, { id: doc.id, base, local, remote, times }, judged)
  if (judged.resolution === null) {
    core.hold(doc, { t: 'file', base, local }, core.by.get(doc.id) ?? null)
    return
  }
  const resolution = judged.resolution
  keepLosers(core, space, doc.id, judged.lost, local, remote)
  doc.write((live) => turn(doc.shape, live, remote, resolution, MINE))
  doc.joined(base)
  doc.flush()
  await project(core, space, entry, doc)
}
