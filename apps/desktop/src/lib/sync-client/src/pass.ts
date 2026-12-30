import { rowName, shownName } from '../../platform/src/api'
import {
  bringMade,
  holdUnread,
  going,
  lostBytes,
  lacksBytes,
  type Making,
  nextOps,
  recoverLost,
  restUnanswered,
  type Room,
  settleFiles,
  still,
} from './files'
import { actedOn, foldedInto, heldBeside, lastPlaced, madeApart, numberedApart, ownFolders } from './folded'
import {
  coalesce,
  feedPageOf,
  type OpsResponse,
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
import { Core, waits } from './core'
import { type Doc, holdsAll } from './docs'
import { foldedOut, foldIn, owedFolded } from './ingest'
import { fileOfUpdates, holdsDocument, shapeOf, unixLines } from './kinds'
import { deleted, dropUnmade, makes, queue, type Ready, readied, unstackedNames } from './create'
import { pullWhole } from './early'
import { hiddenPath, opIn, type Outboxed, type Queued, type SpaceState } from './places'
import { goes, keptHere, listedOnly } from './keeping'
import { notWritten, project, projected, setAside, staysHere, trouble } from './project'
import { madeBy, type OpRecord, withBase } from './records'
import { isOwnFile as carriedOwn, withBlocksOf as withTasksOf } from '@orden/sync-core'
import { loserKeptHere, merges, rejoin } from './rejoin'
import { settle } from './settle'
import type { EntryRow } from './store'
import { FULL, Refused } from './transport'
import { Over, Turn, unlessOver } from './turn'
import { ChangedSince } from './world'

export interface Passed extends Room {
  pulled: number
  pushed: number
  reached: boolean
  finished: boolean
  resting: boolean
}
export const unpassed = (): Passed => ({
  pulled: 0,
  pushed: 0,
  reached: false,
  finished: false,
  resting: false,
  full: false,
  unanswered: new Map(),
})
const EMPTY_SV = Y.encodeStateVector(new Y.Doc())
export async function pass(core: Core, space: SpaceState, told: boolean): Promise<Passed> {
  const passed = unpassed()
  try {
    await unlessOver(passing(new Turn(core, space), passed, told), undefined)
  } finally {
    if (!passed.finished && !passed.resting) space.news = true
  }
  return passed
}
async function passing(turn: Turn, passed: Passed, told: boolean): Promise<void> {
  const { core, space } = turn
  const tried = new Set<unknown>()
  let round: Round
  do {
    round = await goingRound(turn, passed, tried, told)
    told = true
  } while (round.cut && !round.unsettled)
  restUnanswered(core, space, passed)
  await owedFolded(core, space, false)
  dropUnmade(core, space)
  await core.commit()
  if (round.unsettled) throw round.unsettled.error
  passed.reached = true
  const through = round.sent && round.whole && !passed.unanswered.size
  passed.resting = through && awaitsBytes(core, space)
  passed.finished = through && !passed.resting
}
interface Round extends Pulled {
  sent: boolean
  unsettled: { error: unknown } | null
}
async function goingRound(turn: Turn, passed: Passed, tried: Set<unknown>, told: boolean): Promise<Round> {
  const { core, space } = turn
  core.flush()
  unstackedNames(core, space)
  await turn.commit()
  await sendKeeps(turn, passed)
  const sent = await sendOps(turn, passed)
  if (space.news || !told) await readFeed(turn)
  const unsettled = await settleDisk(core, space, true).then(
    () => null,
    (error: unknown) => ({ error }),
  )
  turn.goesOn()
  await settleFiles(turn, passed)
  await recoverLost(turn, passed)
  await owedFolded(core, space, true)
  await turn.commit()
  for (const one of space.outbox) tried.add(one)
  const pushes = () => [...space.entries.values()].filter((entry) => pushable(core, space, entry))
  const pulled = await pullDocs(turn, () => [...space.outbox, ...pushes()].some((one) => !tried.has(one)))
  passed.pulled += pulled.brought
  await mergeDays(core, space)
  turn.goesOn()
  passed.pushed += await pushDocs(turn)
  for (const one of pushes()) tried.add(one)
  return { ...pulled, sent, unsettled }
}
async function sendKeeps(turn: Turn, room: Room): Promise<void> {
  const { space } = turn
  for (const one of [...space.outbox]) {
    if (one.record.t !== 'keep') continue
    try {
      await turn.ask('keep', one.record.keep, () => true)
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      const full = error.status === FULL
      if (full) room.full = true
      else if (!error.told || error.status === 401) throw error
      turn.goesOn()
      if (full) return
      if (!(await loserKeptHere(space, one.record))) continue
      turn.goesOn()
    }
    space.unqueue([one])
    await turn.commit()
  }
}
async function sendOps(turn: Turn, room: Room): Promise<boolean> {
  const { core, space } = turn
  const making: Making = { ready: new Set(), held: new Set(), looked: new Set() }
  const asked = new Set<string>()
  const left = () => space.ops().length - making.ready.size - making.held.size
  for (;;) {
    const before = left()
    await bringMade(turn, room, making)
    await holdUnread(core, space, making)
    if (!going(space, making).length) return true
    const waiting = space.ops().filter((one) => !one.sent)
    const last = coalesce(
      waiting.map(({ op }) => op),
      (id) => space.entries.get(id)?.deleted === true,
    )
    const folded = new Map(fitted(space, numberedApart(space, ownFolders(space, last))).map((op) => [op.op, op]))
    for (const { one, op: was, base } of waiting) {
      const op = folded.get(was.op)
      if (op) space.reword(one, withBase({ t: 'op', op }, base))
    }
    space.unqueue(waiting.flatMap(({ one, op }) => (folded.has(op.op) ? [] : [one])))
    const next = nextOps(space, making)
    const bases = new Map<string, { base?: string; hash?: string }>()
    for (const { op } of next) {
      if (op.t !== 'create' || op.mergeable || op.hash !== undefined || !shapeOf(op.kind)) continue
      const base = (await core.doc(op.id))?.text()
      if (base) bases.set(op.op, { base, hash: await core.world.digest(base) })
    }
    const batch = next.map(({ one }) => one).filter((one) => space.outbox.includes(one))
    const sent = batch.flatMap(opIn).map(({ one, op, base: had }) => {
      const { base = had, hash } = bases.get(op.op) ?? {}
      const at = op.t === 'create' && space.entries.get(op.id)?.local_path
      const theirs = at && core.world.theirs?.(space.full(at)) ? ({ theirs: true } as const) : {}
      const named = op.t === 'create' ? { ...op, ...(hash !== undefined && { hash }), ...theirs } : op
      space.reword(one, withBase({ t: 'op', op: named, sent: true }, base))
      return named
    })
    await turn.commit(true)
    if (!sent.length) {
      if (left() < before) continue
      return false
    }
    if (sent.every(({ op }) => asked.has(op))) return false
    for (const { op } of sent) asked.add(op)
    let answer: OpsResponse
    try {
      answer = await turn.ask('ops', { ops: sent }, opsResponseOf)
    } catch (error) {
      if (!(error instanceof Refused) || !unplaced(space, batch.flatMap(opIn), error)) throw error
      for (const { op } of sent) asked.delete(op)
      await core.commit()
      continue
    }
    const gone = new Set(answer.results.flatMap((one) => ('refused' in one && one.refused === 'gone' ? [one.op] : [])))
    const refusedGone = sent.filter((op) => gone.has(op.op))
    const lost = await lostBytes(turn, refusedGone)
    const ready = new Map<string, Ready | null>()
    for (const op of refusedGone) if (makesAnew(op)) ready.set(op.op, await readiedAnew(core, space, op))
    const unread: { one: Outboxed; op: Op & { t: 'delete' } }[] = []
    const restored = new Set<Outboxed>()
    let byOp = opsOf(space)
    const apart = new Set<string | null>()
    const lasting = lastPlaced(sent)
    const answered = new Set<Outboxed>()
    const leave = () => {
      if (answered.size) space.unqueue(answered)
      answered.clear()
    }
    for (const result of answer.results) {
      const queued = byOp.get(result.op)
      if (!queued) continue
      const { one, op, base } = queued
      const again = (record: OpRecord) => space.reword(one, withBase(record, base), record.op.op)
      byOp.delete(result.op)
      const hash = op.t === 'create' && 'refused' in result ? lost.get(op.id) : undefined
      if (hash !== undefined) {
        again({ t: 'op', op: { ...op, op: core.nextId('o'), seen: space.row.cursor } })
        making.held.add(op.id)
        room.unanswered.set(op.id, hash)
        continue
      }
      if ('refused' in result && result.refused === 'role' && madeBy(op)) {
        again({ t: 'op', op: { ...op, op: core.nextId('o') } })
        making.held.add(op.id)
        staysHere(core, space.entries.get(op.id))
        continue
      }
      if ('refused' in result && result.refused === 'edited' && op.t === 'delete' && op.seen < one.row.seen) {
        unread.push({ one, op })
        continue
      }
      if ('refused' in result && result.refused === 'gone' && carried(op) && core.hasPending(op.id)) {
        again({ t: 'op', op: { ...op, op: core.nextId('o'), seen: space.row.cursor } })
        making.held.add(op.id)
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
        again(madeApart(op, core.nextId('o'), space.row.cursor))
        continue
      }
      if (within && 'ok' in result && lasting.has(op.op)) {
        space.answered(op, result)
        const move: Op = { op: core.nextId('o'), t: 'move', id: op.id, parent: op.parent, seen: space.row.cursor }
        again({ t: 'op', op: move })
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
        if (space.ops(op.id).some((other) => other.op.t === 'delete')) continue
        const create = op.mergeable || base === undefined ? op : { ...op, mergeable: { text: base } }
        core.queue(space, { t: 'merge', merge: { mine: op.id, into: result.merged, create } })
        continue
      }
      if ('refused' in result) {
        refused(core, space, op, result.refused, ready.get(op.op) ?? null, base)
        byOp = opsOf(space)
        continue
      }
      space.answered(op, result)
    }
    leave()
    await turn.commit()
    for (const { one, op } of unread) await deletedAsRead(turn, one, op)
    if (!restored.size) continue
    space.unqueue(restored)
    await core.commit()
  }
}
async function deletedAsRead(turn: Turn, sent: Outboxed, op: Op & { t: 'delete' }): Promise<void> {
  const { core, space } = turn
  const { seen } = sent.row
  const inside = (id: string) => [...space.entries.values()].filter((one) => one.parent === id && !one.deleted)
  const under = (one: EntryRow): EntryRow[] => [one, ...inside(one.id).flatMap(under)]
  const top = () => [...space.entries.values()].filter((one) => one.id === op.id)
  const documents = top()
    .flatMap(under)
    .filter((entry) => entry.written_hash && shapeOf(entry.kind))
    .map((entry) => ({ entry, item: { epoch: core.epochs.get(entry.id) ?? 1 } }))
  const shown = new Map<string, boolean>()
  await pullWhole(turn, documents, async ({ entry }, update) => {
    const mine = await core.shownInBin(entry.id)
    shown.set(entry.id, !!mine && holdsAll(mine, update))
  })
  turn.goesOn()
  if (!space.outbox.includes(sent)) return
  const went = new Set([...space.gone.values()].flatMap((one) => [...one.paths.keys()]))
  const had = (one: EntryRow) =>
    listedOnly(core, space, one)
      ? one.seq !== null && one.seq <= seen
      : (shown.get(one.id) ?? (!!one.written_hash && one.file_key === one.written_hash))
  const hers = (one: EntryRow): boolean =>
    !one.local_path && (one.kind === 'folder' ? went.has(one.id) && inside(one.id).every(hers) : had(one))
  const parts = (one: EntryRow): string[] => (hers(one) ? [one.id] : inside(one.id).flatMap(parts))
  const goes = top().flatMap(parts)
  if (goes.includes(op.id)) {
    const next = core.nextId('o')
    space.reword(sent, { t: 'op', op: { ...op, op: next, seen } }, next)
  } else {
    space.unqueue([sent])
    for (const id of goes) deleted(core, space, id, seen, 'person')
    refused(core, space, op, 'edited', null)
  }
  await turn.commit()
}
export function handing(space: SpaceState, id: string): Outboxed | undefined {
  return space.outbox.find(({ record }) => record.t === 'merge' && record.merge.mine === id)
}
function handedOn(space: SpaceState, mine: string, into: string): void {
  for (const { one, ...record } of space.ops(mine)) {
    if (follows(record.op)) space.reword(one, { ...record, op: { ...record.op, id: into } })
  }
}
const follows = (op: Op) => !madeBy(op) && op.t !== 'delete'
const carried = (op: Op) => op.t === 'rename' || op.t === 'move' || op.t === 'place' || op.t === 'meta'
const opsOf = (space: SpaceState) =>
  new Map(
    space
      .ops()
      .reverse()
      .map((one) => [one.op.op, one] as const),
  )
function fitted(space: SpaceState, ops: Op[]): Op[] {
  const { on, describes } = space.ordering
  if (on && describes) return ops
  return ops.flatMap((op): Op[] => {
    if (op.t === 'meta') return describes ? [op] : []
    if (on) return [op]
    if (op.t === 'place') return []
    if ((op.t === 'move' || madeBy(op)) && op.pos !== undefined) {
      const bare = { ...op }
      delete bare.pos
      return [bare]
    }
    return [op]
  })
}
function unplaced(space: SpaceState, batch: readonly Queued[], error: Refused) {
  if (error.status !== 400) return false
  const placing = ({ op }: Queued) => op.t === 'place' || ((op.t === 'move' || madeBy(op)) && op.pos !== undefined)
  const { on, describes } = space.ordering
  const places = on && batch.some(placing)
  const tells = describes && batch.some(({ op }) => op.t === 'meta')
  if (!places && !tells) return false
  space.orders(on && !places, describes && !tells)
  for (const { one, op, base } of batch) space.reword(one, withBase({ t: 'op', op }, base))
  return true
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
  if (why === 'gone' && carried(op) && space.ops(op.id).some((one) => one.op.t === 'create'))
    again({ ...op, op: core.nextId('o') })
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
  const id = makes(core, space, ready, words)
  space.refusals.delete(id)
  if (holdsDocument(ready.kind)) core.readsAgain(id)
}
export async function readFeed(turn: Turn, heard?: (item: FeedItem) => void): Promise<void> {
  const { core, space } = turn
  let since = core.filesHeard.has(space.id) ? space.row.cursor : 0
  space.news = false
  space.heardOut = false
  for (;;) {
    const read = await turn.ask('feed', { since }, feedPageOf)
    if (read.device !== undefined) core.mine.add(read.device)
    const wanted = core.wanted(space.id)
    for (const said of read.items) {
      const item =
        read.owns && said.kind === 'url' && !said.deleted && said.own !== true ? { ...said, deleted: true } : said
      heard?.(item)
      core.by.set(item.id, item.by)
      const had = space.entries.get(item.id)
      if (had && had.seq !== null && had.seq >= item.seq) {
        const newest = item.hash || null
        if (had.seq === item.seq && item.kind === 'file' && had.file_key !== newest)
          space.put(had, { file_key: newest })
        continue
      }
      const { id, kind, parent, name, deleted, seq, size, at } = item
      space.unsure.delete(id)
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
    const few = read.index === true
    space.orders(read.order === true, read.meta === true)
    if (space.keeping.on !== few) space.keeps(few ? { on: few } : { on: few, refused: false })
    space.says({ cursor: Math.max(space.row.cursor, read.cursor) })
    if (read.more && read.cursor <= since) throw new Over()
    since = read.cursor
    if (!read.more) {
      sure(space)
      core.heardFiles(space.id)
      space.heardOut = !space.news
    }
    await turn.commit()
    if (!read.more) return
  }
}
function sure(space: SpaceState): void {
  for (const id of space.unsure) {
    const entry = space.entries.get(id)
    if (entry) space.put(entry, { deleted: !entry.deleted })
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
      if (typeof entry === 'string') return await goes(core, space, entry)
      const heard = sending && entry.deleted
      const same = heard && !holdsDocument(entry.kind) ? await still(core, space, entry, entry.written_hash) : 'large'
      if (same !== 'large') return same
      const was = await space.disk.look(space.full(entry.local_path))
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
    await projected(core, space, entry)
  }
  await core.commit()
  if (moved.length) core.events.placed?.({ moved: moved.length })
}
function pullable(core: Core, space: SpaceState, entry: EntryRow): boolean {
  if (!Core.isDocument(entry) || entry.seq === null || !space.isLive(entry.id)) return false
  if (core.isHeld(entry.id) || core.carried.has(entry.id) || core.hasPending(entry.id)) return false
  if (core.binned.has(entry.id) || !keptHere(core, space, entry)) return false
  return core.wanted(space.id).has(entry.id) || !core.hasDoc(entry.id)
}
export function lacks(core: Core, space: SpaceState, entry: EntryRow): boolean {
  if (entry.seq === null || core.isHeld(entry.id) || !space.isLive(entry.id)) return false
  if (Core.isDocument(entry)) return pullable(core, space, entry) || (!entry.local_path && core.hasDoc(entry.id))
  return entry.kind === 'file' && lacksBytes(entry)
}
export function awaitsBytes(core: Core, space: SpaceState): boolean {
  return [...core.refusedBytes.keys()].some((id) => {
    const entry = space.entries.get(id)
    return entry !== undefined && lacks(core, space, entry)
  })
}
export async function pullNow(core: Core, space: SpaceState, ids: ReadonlySet<string>): Promise<boolean> {
  const pulling = pullDocs(new Turn(core, space), () => false, ids)
  return (await unlessOver(pulling, null))?.whole === true
}
export async function unfiled(core: Core, space: SpaceState): Promise<void> {
  for (const entry of space.entries.values()) {
    if (entry.local_path || !Core.isDocument(entry) || !core.hasDoc(entry.id)) continue
    if (core.isHeld(entry.id) || !space.isLive(entry.id)) continue
    await projected(core, space, entry)
  }
}
interface Pulled {
  brought: number
  whole: boolean
  cut: boolean
}
const FEW = 6
const EMPTY_AT_MOST = 3
async function pullDocs(turn: Turn, waits: () => boolean, only?: ReadonlySet<string>): Promise<Pulled> {
  const { core, space } = turn
  if (!(await space.disk.here())) return { brought: 0, whole: true, cut: false }
  for (const id of [...core.binned.keys()]) if (space.isLive(id)) core.unbin(id)
  await unfiled(core, space)
  await core.commit()
  const last = new Map([...core.silent].map((id, at) => [id, at + 1]))
  const due = [...space.entries.values()]
    .filter((entry) => (!only || only.has(entry.id)) && pullable(core, space, entry))
    .sort((one, other) => (last.get(one.id) ?? 0) - (last.get(other.id) ?? 0))
  const wanted = core.wanted(space.id)
  let brought = 0
  let whole = true
  let most = due[0] && last.has(due[0].id) ? FEW : PULL_BATCH
  const turned = new Set<string>()
  let empty = 0
  while (due.length) {
    const batch = due.splice(0, most).filter((entry) => pullable(core, space, entry))
    if (!batch.length) continue
    const asking: PullDoc[] = []
    const asked = new Map<string, Doc | null>()
    const anew = new Map<string, number>()
    for (const entry of batch) {
      const { id } = entry
      const doc = await core.doc(id)
      const epoch = wanted.get(id)?.epoch ?? doc?.epoch ?? 1
      const other = doc !== null && epoch !== doc.epoch
      if (other) anew.set(id, epoch)
      asked.set(id, doc)
      asking.push({ id, epoch, sv: doc && !other ? doc.confirmedSv() : EMPTY_SV })
    }
    const answer = await turn.ask('pull', { docs: asking, part: true }, pullResponseOf)
    const answered = new Set(answer.docs.map(({ id }) => id))
    const left = batch.filter(({ id }) => !answered.has(id))
    due.push(...left)
    if (left.length === batch.length) {
      const few = batch.length <= FEW
      for (const { id } of left) {
        core.silent.delete(id)
        core.silent.add(id)
        if (few && core.gives) core.stuck.add(id)
      }
      empty += 1
      const cut = waits() || (brought > 0 && space.news)
      const all = few && due.length === left.length
      if (cut || all || empty === EMPTY_AT_MOST) return { brought, whole: false, cut }
      most = FEW
      continue
    }
    core.gives = true
    most = PULL_BATCH
    empty = 0
    const filing: Promise<void>[] = []
    for (const one of answer.docs) {
      const entry = space.entries.get(one.id)
      core.stuck.delete(one.id)
      core.silent.delete(one.id)
      if (!entry || 'refused' in one) continue
      const shape = shapeOf(entry.kind) ?? 'words'
      let doc = await core.doc(one.id)
      if (doc !== (asked.get(one.id) ?? null)) {
        due.push(entry)
        continue
      }
      if (!pullable(core, space, entry)) continue
      if ('epoch' in one) {
        wanted.set(one.id, { docSeq: wanted.get(one.id)?.docSeq ?? 0, epoch: one.epoch })
        if (turned.has(one.id)) whole = false
        else due.push(entry)
        turned.add(one.id)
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
    await turn.commit()
    core.rested()
    if (due.length && waits()) return { brought, whole: false, cut: true }
  }
  return { brought, whole, cut: false }
}
async function mergeDays(core: Core, space: SpaceState) {
  for (const one of [...space.outbox]) {
    if (one.record.t !== 'merge') continue
    const { mine, into, create, after } = one.record.merge
    const ours = await core.doc(mine)
    const done = () => space.unqueue([one])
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
      theirs.becomes(remote, withTasksOf(remote, words))
    } else {
      const sides = { base, local: words, remote, times: { local: ours.pendingAt, remote: theirs.pendingAt } }
      merges(core, space, theirs, sides, { t: 'merge', base, local: words, from: mine }, core.by.get(into) ?? null)
    }
    if (!core.isHeld(into)) await project(core, space, target, theirs)
    await core.commit()
  }
}
async function offDisk(core: Core, space: SpaceState, mine: string): Promise<boolean> {
  const entry = space.entries.get(mine)
  if (!entry?.local_path) return true
  const path = entry.local_path
  const full = space.full(path)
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
function pushable(core: Core, space: SpaceState, entry: EntryRow): boolean {
  if (!Core.isDocument(entry) || entry.seq === null) return false
  if (core.isHeld(entry.id) || core.carried.has(entry.id) || resting(core, space, entry.id)) return false
  return core.hasPending(entry.id)
}
export interface Refusal {
  why: DocRefusal
  times: number
  at: number
  wait: number
}
const AGAIN = 2_000
const LONGEST = 30 * 60_000
export function resting(core: Core, space: SpaceState, id: string): boolean {
  const refused = space.refusals.get(id)
  return !!refused && waits(core, refused)
}
function refusedAgain(core: Core, space: SpaceState, entry: EntryRow, why: DocRefusal): void {
  const before = space.refusals.get(entry.id)
  const times = before?.why === why ? before.times + 1 : 1
  const wait = Math.min(AGAIN * 4 ** (times - 1), LONGEST)
  space.refusals.set(entry.id, { why, times, at: core.world.now(), wait })
  if (why === 'large' && times === 1) trouble(core, `${shownName(entry.name)} is too large to sync`)
}
async function pushDocs(turn: Turn): Promise<number> {
  const { core, space } = turn
  const due = [...space.entries.values()].filter((entry) => pushable(core, space, entry))
  let pushed = 0
  while (due.length) {
    const going: PushDoc[] = []
    const docs = new Map<string, Doc>()
    let bytes = 0
    for (let entry = due[0]; entry && going.length < PUSH_BATCH; entry = due[0]) {
      const doc = await core.doc(entry.id)
      doc?.flush()
      const out = doc?.outgoing(() => core.nextId('p'))
      const size = out?.update.byteLength ?? 0
      const large = size > MOST_UPDATE_BYTES
      if (!large && going.length && bytes + size > PUSH_BYTES) break
      due.shift()
      if (large) {
        doc?.land()
        refusedAgain(core, space, entry, 'large')
      }
      if (!doc || !out || large) continue
      bytes += size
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
    await turn.commit()
    if (!going.length) continue
    const answer = await turn.ask('push', { docs: going }, pushResponseOf)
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
        refusedAgain(core, space, entry, one.refused)
        if (one.refused === 'gone' && entry.deleted) {
          queue(core, space, { t: 'restore', id: one.id })
        }
        continue
      }
      space.refusals.delete(one.id)
      if ('ok' in one) {
        if (entry.deleted) space.news = true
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
        await newEpoch(turn, entry, doc, one.epoch)
      }
    }
    await turn.commit()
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
      refusedAgain(core, space, entry, 'role')
      return
    }
    space.refusals.delete(entry.id)
    if (kept?.text.trim() && entry.local_path) await setAside(core, space, entry, kept, doc.text(), act)
  })
  await project(core, space, entry, doc)
}
async function newEpoch(turn: Turn, entry: EntryRow, doc: Doc, epoch: number): Promise<void> {
  const { core, space } = turn
  const asked = { docs: [{ id: doc.id, epoch, sv: EMPTY_SV }], part: true }
  const whole = (await turn.ask('pull', asked, pullResponseOf)).docs.find((one) => one.id === doc.id)
  if (!whole || !('update' in whole)) return
  const remote = fileOfUpdates(doc.shape, whole.update)
  const base = doc.baseAgainst(remote)
  const local = doc.text()
  doc.restart(whole.update, whole.seq, epoch, core.freshClient())
  if (local !== remote && local !== base) {
    const sides = { base, local, remote, times: { local: doc.pendingAt, remote: core.world.now() } }
    if (!merges(core, space, doc, sides, { t: 'file', base, local }, core.by.get(doc.id) ?? null)) return
    doc.joined(base)
  }
  await project(core, space, entry, doc)
}
