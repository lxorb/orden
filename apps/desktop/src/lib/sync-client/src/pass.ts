import { rowName, shownName } from '../../platform/src/api'
import {
  bringMade,
  holdUnread,
  goes,
  lostBytes,
  type Making,
  nextOps,
  recoverLost,
  restUnanswered,
  type Room,
  settleFiles,
} from './files'
import {
  actedOn,
  emptiedGone,
  foldedInto,
  heldBeside,
  lastPlaced,
  madeApart,
  movedAs,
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
import { Core, type Holding } from './core'
import type { Doc } from './docs'
import { MINE } from './docs'
import { foldedLate, foldIn, readAgain } from './ingest'
import { fileOfUpdates, holdsDocument, judge, shapeOf, turn, unixLines } from './kinds'
import { dropUnmade, made, unstackedNames } from './create'
import { type Outboxed, settle, type SpaceState } from './places'
import { keepingChange, keptHere } from './keeping'
import { notWritten, project, setAside, trouble } from './project'
import {
  againstBytes,
  emptiedRow,
  unsureRow,
  type Merging,
  type OpRecord,
  type Outgoing,
  outgoingBytes,
  withBase,
} from './records'
import { isOwnFile as carriedOwn, withBlocksOf as withTasksOf } from '@orden/sync-core'
import { keepLosers, rejoin } from './rejoin'
import { put, remove, type Change, type EntryRow } from './store'
import { FULL, Refused } from './transport'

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
  await core.commit(flushAll(core))
  await core.commit(unstackedNames(core, space))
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
  await core.commit(await readAgain(core, space))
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
  if (core.unfolded.size) await core.commit(await foldedLate(core, space))
  if (unsettled) throw unsettled.error
  passed.finished = !passed.unanswered.size
  return passed
}
export function flushAll(core: Core): Change[] {
  for (const doc of core.docs.values()) doc.flush()
  return core.dirtyChanges()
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
      if (!alive()) return false
    }
    space.outbox = space.outbox.filter((other) => other !== one)
    await core.commit([remove('outbox', one.row.op_id)])
  }
  return true
}
async function sendOps(core: Core, space: SpaceState, alive: () => boolean, room: Room): Promise<boolean> {
  const making: Making = { ready: new Set(), held: new Set(), looked: new Set() }
  for (let round = 0; round < 1000; round += 1) {
    if (!(await bringMade(core, space, alive, room, making))) return false
    await holdUnread(core, space, making)
    if (!space.outbox.some((one) => goes(one, making))) return true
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
    const changes: Change[] = []
    const kept = new Map(folded.map((op) => [op.op, op]))
    const had = new Set(waiting.map((one) => (one.record.t === 'op' ? one.record.op.op : '')))
    const splits = folded.filter((op) => !had.has(op.op))
    const queue: Outboxed[] = []
    for (const one of space.outbox) {
      if (one.record.t !== 'op' || one.record.sent) {
        queue.push(one)
        continue
      }
      const id = one.record.op.op
      const op = kept.get(id)
      if (op) {
        const record = withBase({ t: 'op', op }, one.record.base)
        const bytes = outgoingBytes(record)
        one.record = record
        if (!sameBytes(bytes, one.row.op)) {
          one.row = { ...one.row, op: bytes }
          changes.push(put('outbox', one.row))
        }
        queue.push(one)
      } else {
        changes.push(remove('outbox', one.row.op_id))
      }
      for (const split of splits) {
        if (!split.op.startsWith(`${id}.`)) continue
        const record: Outgoing = { t: 'op', op: split }
        const row = { ...one.row, op_id: split.op, op: outgoingBytes(record) }
        changes.push(put('outbox', row))
        queue.push({ row, record })
      }
    }
    space.outbox = queue
    changes.push(...unmade(core, space, waiting, folded))
    const batch = nextOps(space, making)
    for (const one of batch) {
      if (one.record.t !== 'op') continue
      const op = one.record.op
      let base = one.record.base
      if (op.t === 'create' && !op.mergeable && op.hash === undefined && shapeOf(op.kind)) {
        const text = (await core.doc(op.id))?.text()
        if (text) {
          op.hash = await core.world.digest(text)
          base = text
        }
      }
      one.record = withBase({ t: 'op', op, sent: true }, base)
      one.row = { ...one.row, op: outgoingBytes(one.record) }
      changes.push(put('outbox', one.row))
    }
    space.changed()
    await core.commit(changes)
    if (!alive()) return false
    if (!batch.length) continue
    const sent = batch.flatMap((one) => (one.record.t === 'op' ? [one.record.op] : []))
    let reply: unknown
    try {
      reply = await ask(core, space, 'ops', { ops: sent })
    } catch (error) {
      if (!(error instanceof Refused) || !unplaced(space, batch, error)) throw error
      await core.commit(changesOf(core, space, batch))
      continue
    }
    if (!alive() || reply === null) return false
    const answer = opsResponseOf(reply)
    if (!answer) throw new Error('the account answered the ops with something else')
    const gone = new Set(answer.results.flatMap((one) => ('refused' in one && one.refused === 'gone' ? [one.op] : [])))
    const lost = await lostBytes(
      core,
      space,
      sent.filter((op) => gone.has(op.op)),
    )
    if (!alive()) return false
    const done: Change[] = []
    let byOp = opsOf(space)
    const apart = new Set<string | null>()
    const last = lastPlaced(sent)
    const again = (one: Outboxed, record: OpRecord) => {
      done.push(remove('outbox', one.row.op_id))
      one.record = withBase(record, one.record.t === 'op' ? one.record.base : undefined)
      one.row = { ...one.row, op_id: record.op.op, op: outgoingBytes(one.record) }
      done.push(put('outbox', one.row), core.counterRow())
    }
    const unsure = [...space.unsure].join('\n')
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
      const within = 'parent' in op && apart.has(op.parent)
      const folds = op.t === 'mkdir' || (op.t === 'create' && !shapeOf(op.kind))
      const acted = folds ? actedOn(space, op.id) : undefined
      if ('merged' in result && (within || acted || heldBeside(space, op, space.entries.get(result.merged)))) {
        apart.add(op.id)
        if (op.t === 'mkdir' || op.t === 'create') done.push(...movedAs(acted, op.name))
        again(one, madeApart(op, core.nextId('o'), space.row.cursor))
        continue
      }
      if (within && 'ok' in result && last.has(op.op)) {
        done.push(...core.entryChanges(space.answered(op, result)))
        const move: Op = { op: core.nextId('o'), t: 'move', id: op.id, parent: op.parent, seen: space.row.cursor }
        again(one, { t: 'op', op: move })
        continue
      }
      answered.add(one)
      if (op.t === 'create') core.refusedBytes.delete(op.id)
      done.push(remove('outbox', one.row.op_id))
      if ('merged' in result || 'refused' in result) leave()
      if ('merged' in result && folds) {
        done.push(...foldedInto(space, op.id, result.merged))
        byOp = opsOf(space)
        continue
      }
      if ('merged' in result && op.t === 'create') {
        if (deleting(space, op.id)) continue
        const base = one.record.base
        const create = op.mergeable || base === undefined ? op : { ...op, mergeable: { text: base } }
        const merge: Merging = { mine: op.id, into: result.merged, create }
        const { one: queued, change } = core.outgoing(space, { t: 'merge', merge }, space.row.cursor)
        space.outbox.push(queued)
        done.push(change, core.counterRow())
        continue
      }
      if ('refused' in result) {
        done.push(...(await refused(core, space, op, result.refused, one.record.base)))
        byOp = opsOf(space)
        continue
      }
      done.push(...core.entryChanges(space.answered(op, result)))
    }
    leave()
    if ([...space.unsure].join('\n') !== unsure) done.push(put('meta', unsureRow(space.id, space.unsure)))
    done.push(...core.orderChanges(space))
    space.changed()
    await core.commit(done)
    if (!alive()) return false
  }
  return true
}
function deleting(space: SpaceState, id: string): boolean {
  return space.outbox.some(({ record }) => record.t === 'op' && record.op.t === 'delete' && record.op.id === id)
}
function handing(space: SpaceState, id: string): Outboxed | undefined {
  return space.outbox.find(({ record }) => record.t === 'merge' && record.merge.mine === id)
}
function remaking(space: SpaceState, id: string): boolean {
  return space.outbox.some(({ record }) => record.t === 'op' && record.op.t === 'create' && record.op.id === id)
}
function handedOn(space: SpaceState, mine: string, into: string): Change[] {
  const changes: Change[] = []
  for (const one of space.outbox) {
    if (one.record.t !== 'op' || one.record.op.id !== mine || !follows(one.record.op)) continue
    one.record = { ...one.record, op: { ...one.record.op, id: into } }
    one.row = { ...one.row, op: outgoingBytes(one.record) }
    changes.push(put('outbox', one.row))
  }
  return changes
}
const follows = (op: Op) => op.t !== 'create' && op.t !== 'mkdir' && op.t !== 'delete'
const carried = (op: Op) => op.t === 'rename' || op.t === 'move' || op.t === 'place' || op.t === 'meta'
function enqueue(core: Core, space: SpaceState, op: Op): Change[] {
  const { one, change } = core.outgoing(space, { t: 'op', op }, space.row.cursor)
  space.outbox.push(one)
  return [change, core.counterRow()]
}
function opsOf(space: SpaceState): Map<string, Outboxed> {
  const out = new Map<string, Outboxed>()
  for (const one of space.outbox) {
    if (one.record.t === 'op' && !out.has(one.record.op.op)) out.set(one.record.op.op, one)
  }
  return out
}
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false
  for (let at = 0; at < a.byteLength; at++) if (a[at] !== b[at]) return false
  return true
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
  space.repositioned = true
  for (const one of batch) {
    if (one.record.t !== 'op') continue
    one.record = withBase({ t: 'op', op: one.record.op }, one.record.base)
    one.row = { ...one.row, op: outgoingBytes(one.record) }
  }
  space.changed()
  return true
}
function changesOf(core: Core, space: SpaceState, batch: readonly Outboxed[]): Change[] {
  return [...batch.map((one) => put('outbox', one.row)), ...core.orderChanges(space)]
}
function unmade(core: Core, space: SpaceState, waiting: readonly Outboxed[], folded: readonly Op[]): Change[] {
  const left = new Set(folded.map((op) => op.id))
  const ids = waiting.flatMap(({ record }) =>
    record.t === 'op' && (record.op.t === 'create' || record.op.t === 'mkdir') && !left.has(record.op.id)
      ? [record.op.id]
      : [],
  )
  return dropUnmade(core, space, ids)
}
export async function refused(core: Core, space: SpaceState, op: Op, why: string, base?: string): Promise<Change[]> {
  if (op.t === 'delete' && why === 'edited') {
    const entry = space.entries.get(op.id)
    if (entry) {
      const name = rowName(entry.name, entry.kind === 'folder')
      core.events.resurrected?.({ id: op.id, name, device: core.by.get(op.id) ?? '' })
    }
    return []
  }
  const held = why === 'gone' ? handing(space, op.id) : undefined
  if (held?.record.t === 'merge') {
    if (!follows(op)) return []
    const merge = held.record.merge
    const handed = enqueue(core, space, { ...op, op: core.nextId('o'), id: merge.into })
    if (!carried(op)) return handed
    held.record = { t: 'merge', merge: { ...merge, after: [...(merge.after ?? []), op] } }
    held.row = { ...held.row, op: outgoingBytes(held.record) }
    return [put('outbox', held.row), ...handed]
  }
  if (why === 'gone' && carried(op) && remaking(space, op.id))
    return enqueue(core, space, { ...op, op: core.nextId('o') })
  if ((op.t === 'create' || op.t === 'mkdir') && why === 'role') {
    space.entries.delete(op.id)
    return [remove('entries', op.id), ...core.forgetChanges(op.id)]
  }
  if (op.t === 'create' && why === 'gone' && op.parent !== null) {
    const again: Op = { ...op, op: core.nextId('o'), parent: null, seen: space.row.cursor }
    const { one, change } = core.outgoing(space, withBase({ t: 'op', op: again }, base), space.row.cursor)
    space.outbox.push(one)
    return [change, core.counterRow()]
  }
  if (op.t === 'restore' && why === 'gone') return await remade(core, space, op.id)
  if (op.t === 'create' && why === 'gone' && op.parent === null) {
    return await madeAnew(core, space, op.id)
  }
  return []
}
export async function madeAnew(core: Core, space: SpaceState, id: string): Promise<Change[]> {
  const entry = space.entries.get(id)
  if (!entry?.local_path || entry.seq !== null) return []
  const path = entry.local_path
  const full = core.world.join(space.row.root, path)
  const seen = holdsDocument(entry.kind) ? await core.world.disk.look(full) : null
  if (seen && seen.kind !== 'text') return []
  const text = seen?.text
  space.entries.delete(id)
  space.changed()
  const changes: Change[] = [remove('entries', id), ...core.forgetChanges(id)]
  const again = await made(core, space, {
    path,
    folder: entry.kind === 'folder',
    ...(entry.kind === 'folder' ? {} : { kind: entry.kind as Exclude<EntryKind, 'folder'> }),
    ...(text === undefined ? {} : { text: unixLines(text) }),
  })
  return [...changes, ...again.changes]
}
async function remade(core: Core, space: SpaceState, id: string): Promise<Change[]> {
  const entry = space.entries.get(id)
  if (!entry?.local_path) return []
  const full = core.world.join(space.row.root, entry.local_path)
  const seen = holdsDocument(entry.kind) ? await core.world.disk.look(full) : null
  if (seen && seen.kind !== 'text') return []
  const text = seen?.text
  const path = entry.local_path
  entry.local_path = ''
  const again = await made(core, space, {
    path,
    folder: entry.kind === 'folder',
    id,
    kind: entry.kind as EntryKind,
    ...(text === undefined ? {} : { text }),
  })
  return again.changes
}
export async function readFeed(
  core: Core,
  space: SpaceState,
  alive: () => boolean,
  heard?: (item: FeedItem) => void,
): Promise<boolean> {
  for (let page = 0; page < 10_000; page += 1) {
    const reply = await ask(core, space, 'feed', { since: space.row.cursor })
    if (!alive() || reply === null) return false
    const read = feedPageOf(reply)
    if (!read) throw new Error('the account answered the feed with something else')
    if (read.device !== undefined) core.mine.add(read.device)
    const changes: Change[] = []
    const wanted = core.wanted(space.id)
    const unsure = [...space.unsure].join('\n')
    for (const said of read.items) {
      const item =
        read.owns && said.kind === 'url' && !said.deleted && said.own !== true ? { ...said, deleted: true } : said
      heard?.(item)
      space.unsure.delete(item.id)
      core.by.set(item.id, item.by)
      const had = space.entries.get(item.id)
      if (had && had.seq !== null && had.seq >= item.seq) continue
      const entry: EntryRow = had ?? {
        id: item.id,
        space_id: space.id,
        kind: item.kind,
        parent: item.parent,
        name: item.name,
        local_path: '',
        file_key: null,
        written_hash: null,
        mtime: null,
        size: null,
        seq: item.seq,
        deleted: item.deleted,
      }
      entry.kind = item.kind
      entry.parent = item.parent
      entry.name = item.name
      entry.deleted = item.deleted
      entry.seq = item.seq
      if (item.kind === 'file') {
        entry.file_key = item.hash || null
        entry.size = item.size
      } else if (core.world.lazy && shapeOf(item.kind)) {
        entry.size = item.size
        entry.mtime = item.at
      }
      if (space.ordering.positions.get(item.id) !== item.pos) {
        if (item.pos === undefined) space.ordering.positions.delete(item.id)
        else space.ordering.positions.set(item.id, item.pos)
        space.repositioned = true
      }
      space.heardMeta(item.id, item.meta)
      space.entries.set(item.id, entry)
      changes.push(put('entries', { ...entry }))
      if (item.epoch !== undefined) core.epochs.set(item.id, item.epoch)
      if (shapeOf(item.kind) && item.docSeq !== undefined) {
        const pulled = core.numbers.get(item.id)?.pulled ?? -1
        if (item.docSeq > pulled || !core.hasDoc(item.id)) {
          wanted.set(item.id, { docSeq: item.docSeq, epoch: item.epoch ?? 1 })
        }
      }
    }
    if (space.ordering.on !== (read.order === true)) {
      space.ordering.on = read.order === true
      space.repositioned = true
    }
    if (space.ordering.describes !== (read.meta === true)) {
      space.ordering.describes = read.meta === true
      space.repositioned = true
    }
    if (space.keeping.on !== (read.index === true)) {
      space.keeping.on = read.index === true
      if (!space.keeping.on) delete space.keeping.refused
      changes.push(keepingChange(space))
    }
    const asked = space.row.cursor
    space.row.cursor = Math.max(space.row.cursor, read.cursor)
    const whole = !read.more || space.row.cursor === asked
    if (whole) changes.push(...core.entryChanges(sure(space)))
    if ([...space.unsure].join('\n') !== unsure) changes.push(put('meta', unsureRow(space.id, space.unsure)))
    changes.push(put('spaces', { ...space.row }), ...core.orderChanges(space))
    space.changed()
    await core.commit(changes)
    if (!alive()) return false
    if (whole) return true
  }
  return true
}
function sure(space: SpaceState): EntryRow[] {
  const back: EntryRow[] = []
  for (const id of space.unsure) {
    const entry = space.entries.get(id)
    if (!entry?.deleted) continue
    entry.deleted = false
    back.push(entry)
  }
  space.unsure.clear()
  return back
}
export async function settleDisk(core: Core, space: SpaceState, sending = false) {
  if (core.world.there && !(await core.world.there(space))) return
  const forgets: Change[] = []
  const emptied = [...space.emptied].join('\n')
  const moved = await settle(space, {
    disk: core.world.disk,
    join: (folder, path) => core.world.join(folder, path),
    keeps: (id) =>
      core.hasPending(id) ||
      core.isHeld(id) ||
      (sending && core.touched.has(id) && space.entries.get(id)?.deleted === true),
    forget: (id) => forgets.push(...core.forgetChanges(id)),
    busy: (id) => core.inHand.has(id),
  })
  const wanted = space.paths()
  const placed: Change[] = []
  for (const entry of moved) {
    if (entry.local_path || !wanted.has(entry.id) || !holdsDocument(entry.kind) || core.isHeld(entry.id)) continue
    const doc = await core.doc(entry.id)
    if (doc) placed.push(...(await project(core, space, entry, doc)))
  }
  await core.commit([...core.entryChanges(moved), ...forgets, ...placed])
  if (moved.length) core.events.placed?.({ moved: moved.length })
  if (space.emptied.size) await emptiedGone(space, core.world.disk, (root, path) => core.world.join(root, path))
  if ([...space.emptied].join('\n') !== emptied) await core.commit([put('meta', emptiedRow(space.id, space.emptied))])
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
async function cameBackUnsent(core: Core, space: SpaceState): Promise<Change[]> {
  const changes: Change[] = []
  for (const id of [...core.binned.keys()]) {
    const entry = space.entries.get(id)
    const unsent = entry && space.isLive(id) ? await core.unbinned(id) : null
    if (!entry || !unsent) continue
    changes.push(...unsent.changes)
    if (!entry.local_path) changes.push(...(await project(core, space, entry, unsent.doc)))
  }
  return changes
}
async function unfiled(core: Core, space: SpaceState): Promise<Change[]> {
  const changes: Change[] = []
  for (const entry of space.entries.values()) {
    if (entry.local_path || !Core.isDocument(entry) || !core.hasDoc(entry.id)) continue
    if (core.isHeld(entry.id) || !space.isLive(entry.id)) continue
    const doc = await core.doc(entry.id)
    if (doc) changes.push(...(await project(core, space, entry, doc)))
  }
  return changes
}
async function pullDocs(
  core: Core,
  space: SpaceState,
  alive: () => boolean,
  only?: ReadonlySet<string>,
): Promise<number | null> {
  if (core.world.there && !(await core.world.there(space))) return 0
  await core.commit([...(await cameBackUnsent(core, space)), ...(await unfiled(core, space))])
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
    const changes: Change[] = []
    for (const one of answer.docs) {
      const entry = space.entries.get(one.id)
      if (!entry) continue
      if (core.hasPending(one.id) || core.isHeld(one.id) || core.carried.has(one.id)) continue
      if ('refused' in one) {
        wanted.delete(one.id)
        continue
      }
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
      if (doc && epoch !== undefined) {
        doc.restart(one.update, one.seq, epoch, core.freshClient())
        doc.pulled = 0
      } else {
        doc ??= core.made(one.id, shape, wanted.get(one.id)?.epoch ?? 1)
        doc.took(one.update, one.seq)
      }
      doc.pulled = Math.max(doc.pulled, wanted.get(one.id)?.docSeq ?? 0)
      wanted.delete(one.id)
      changes.push(...core.docChanges(doc))
      try {
        changes.push(...(await foldedThenProjected(core, space, entry, doc)))
      } catch (error) {
        notWritten(core, space, entry, doc, error)
      }
      if (!wanted.has(one.id)) brought += 1
    }
    await core.commit(changes)
    if (!alive()) return null
  }
  return brought
}
async function foldedThenProjected(core: Core, space: SpaceState, entry: EntryRow, doc: Doc): Promise<Change[]> {
  const changes = entry.local_path ? await foldIn(core, space, entry) : []
  if (core.isHeld(entry.id)) return changes
  return [...changes, ...(await project(core, space, entry, doc))]
}
async function mergeDays(core: Core, space: SpaceState) {
  for (const one of [...space.outbox]) {
    if (one.record.t !== 'merge') continue
    const { mine, into, create, after } = one.record.merge
    const changes: Change[] = []
    const ours = await core.doc(mine)
    const words = ours?.text() ?? null
    const done = () => {
      space.outbox = space.outbox.filter((other) => other !== one)
      changes.push(remove('outbox', one.row.op_id))
    }
    if (words === null) {
      done()
      await core.commit(changes)
      continue
    }
    const target = space.entries.get(into)
    if (target?.deleted) {
      const plain: Op = { ...create, op: core.nextId('o'), seen: space.row.cursor }
      delete (plain as { mergeable?: unknown }).mergeable
      const record = withBase({ t: 'op', op: plain }, create.mergeable?.text)
      const { one: queued, change } = core.outgoing(space, record, space.row.cursor)
      space.outbox.push(queued)
      changes.push(change)
      for (const op of after ?? []) changes.push(...enqueue(core, space, { ...op, op: core.nextId('o'), id: mine }))
      done()
      await core.commit([...changes, core.counterRow()])
      continue
    }
    const theirs = await core.doc(into)
    if (!theirs || !target || core.hasPending(into) || core.isHeld(into)) continue
    if (core.pinned.has(mine) || !(await readIn(core, space, mine))) continue
    changes.push(...(await handedOver(core, space, mine)), ...handedOn(space, mine, into))
    const base = create.mergeable?.text ?? ''
    const remote = theirs.text()
    if (target.parent === null && carriedOwn(target.name)) {
      const resolution = withTasksOf(remote, words)
      theirs.write((live) => turn(theirs.shape, live, remote, resolution, MINE))
      theirs.flush()
      changes.push(...core.docChanges(theirs))
      changes.push(...(await project(core, space, target, theirs)))
    } else {
      const times = { local: ours?.pendingAt ?? 0, remote: theirs.pendingAt }
      const judged = judge(theirs.shape, base, words, remote, times)
      const held = judged.resolution === null
      core.classified.push({
        id: into,
        base,
        local: words,
        remote,
        times,
        held,
        ...(judged.merged === undefined ? {} : { merged: judged.merged }),
      })
      if (judged.resolution === null) {
        const against = { t: 'merge', base, local: words, from: mine } as const
        const holding: Holding = {
          row: {
            id: into,
            remote: againstBytes(against),
            remote_sv: new Uint8Array(),
            device: core.by.get(into) ?? null,
            at: core.world.now(),
          },
          against,
        }
        changes.push(...core.holdChanges(holding))
      } else {
        const resolution = judged.resolution
        changes.push(...keepLosers(core, space, into, judged.lost, words, remote))
        theirs.write((live) => turn(theirs.shape, live, remote, resolution, MINE))
        theirs.flush()
        changes.push(...core.docChanges(theirs))
        changes.push(...(await project(core, space, target, theirs)))
      }
    }
    done()
    space.changed()
    await core.commit(changes)
  }
}
async function readIn(core: Core, space: SpaceState, mine: string): Promise<boolean> {
  const path = space.entries.get(mine)?.local_path
  if (!path) return true
  const full = core.world.join(space.row.root, path)
  const seen = await core.world.disk.look(full)
  if (seen.kind !== 'text') return seen.kind === 'gone'
  return (await core.world.digest(unixLines(seen.text))) === space.entries.get(mine)?.written_hash
}
async function handedOver(core: Core, space: SpaceState, mine: string): Promise<Change[]> {
  const path = space.entries.get(mine)?.local_path
  if (path) {
    const full = core.world.join(space.row.root, path)
    if (await core.world.disk.exists(full)) await core.world.disk.remove(full, 'file')
  }
  space.entries.delete(mine)
  return [remove('entries', mine), ...core.forgetChanges(mine)]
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
    const before: Change[] = []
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
        before.push(...core.docChanges(doc))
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
      before.push(...core.docChanges(doc))
    }
    if (!going.length) {
      if (before.length) await core.commit(before)
      continue
    }
    await core.commit([...before, core.counterRow()])
    if (!alive()) return null
    const reply = await ask(core, space, 'push', { docs: going })
    if (!alive() || reply === null) return null
    const answer = pushResponseOf(reply)
    if (!answer) throw new Error('the account answered the push with something else')
    const changes: Change[] = []
    for (const one of answer.docs) {
      const doc = docs.get(one.id)
      const entry = space.entries.get(one.id)
      if (!doc || !entry || !core.current(doc)) continue
      if ('refused' in one && one.refused === 'role') {
        doc.land()
        refusals.get(core)?.delete(one.id)
        changes.push(...(await readOnly(core, space, entry, doc)))
        continue
      }
      if ('refused' in one) {
        doc.land()
        refusedAgain(core, entry, one.refused)
        changes.push(...core.docChanges(doc))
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
          changes.push(...(await rejoin(core, space, doc, one.moved, one.seq, one.at, by)).changes)
          if (!core.isHeld(one.id)) changes.push(...(await project(core, space, entry, doc)))
        }
      } else {
        doc.land()
        changes.push(...(await newEpoch(core, space, entry, doc, one.epoch)))
      }
      changes.push(...core.docChanges(doc))
    }
    await core.commit(changes)
    if (!alive()) return null
  }
  return pushed
}
async function readOnly(core: Core, space: SpaceState, entry: EntryRow, doc: Doc): Promise<Change[]> {
  const local = doc.text()
  doc.letPendingGo(core.freshClient())
  const theirs = doc.text()
  const lost = entry.local_path !== '' && local.trim() !== '' && local !== theirs
  if (lost) await setAside(core, space, entry.local_path, local, theirs)
  return [...core.docChanges(doc), ...(await project(core, space, entry, doc))]
}
async function newEpoch(core: Core, space: SpaceState, entry: EntryRow, doc: Doc, epoch: number): Promise<Change[]> {
  const reply = await ask(core, space, 'pull', {
    docs: [{ id: doc.id, epoch, sv: EMPTY_SV }],
    part: true,
  })
  const answer = reply === null ? null : pullResponseOf(reply)
  const whole = answer?.docs.find((one) => one.id === doc.id)
  if (!whole || !('update' in whole)) return []
  const base = doc.confirmedText()
  const local = doc.text()
  const remote = fileOfUpdates(doc.shape, whole.update)
  doc.restart(whole.update, whole.seq, epoch, core.freshClient())
  if (local === remote || local === base) return await project(core, space, entry, doc)
  const times = { local: doc.pendingAt, remote: core.world.now() }
  const judged = judge(doc.shape, base, local, remote, times)
  core.classified.push({
    id: doc.id,
    base,
    local,
    remote,
    times,
    held: judged.resolution === null,
    ...(judged.merged === undefined ? {} : { merged: judged.merged }),
  })
  if (judged.resolution === null) {
    const against = { t: 'file', base, local } as const
    return core.holdChanges({
      row: {
        id: doc.id,
        remote: againstBytes(against),
        remote_sv: new Uint8Array(),
        device: core.by.get(doc.id) ?? null,
        at: core.world.now(),
      },
      against,
    })
  }
  const resolution = judged.resolution
  const changes = keepLosers(core, space, doc.id, judged.lost, local, remote)
  doc.write((live) => turn(doc.shape, live, remote, resolution, MINE))
  doc.flush()
  changes.push(...core.docChanges(doc), ...(await project(core, space, entry, doc)))
  return changes
}
