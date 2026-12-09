import { uncounted } from '@orden/markdown/paths'
import { nameKey, type Op } from '@orden/sync-core'
import { folderOf, leftBehind, type Outboxed, type SpaceState } from './places'
import type { Disk } from './world'
import { emptiedRow, goneRow, type Outgoing, outgoingBytes } from './records'
import { put, remove, type Change, type EntryRow } from './store'

function movedOp(op: Op, mine: string, into: string): Op {
  let next = op
  if (next.id === mine) next = { ...next, id: into }
  if ('parent' in next && next.parent === mine) next = { ...next, parent: into }
  return next
}
function movedKey<T>(map: Map<string, T>, mine: string, into: string): boolean {
  const had = map.get(mine)
  if (had === undefined) return false
  map.delete(mine)
  if (!map.has(into)) map.set(into, had)
  return true
}
export function actedOn(space: SpaceState, id: string): Outboxed | undefined {
  return space.outbox.find(
    ({ record }) =>
      record.t === 'op' &&
      !record.sent &&
      record.op.id === id &&
      (record.op.t === 'rename' || record.op.t === 'move' || record.op.t === 'delete'),
  )
}
export function heldBeside(space: SpaceState, made: Op, into: EntryRow | undefined): boolean {
  if (made.t !== 'mkdir' || !into || into.id === made.id || into.deleted || into.seq === null) return false
  return into.seq <= made.seen || actedOn(space, into.id) !== undefined
}
export function ownFolders(space: SpaceState, ops: readonly Op[]): Op[] {
  if (!ops.some((op) => op.t === 'mkdir' && op.mergeable)) return [...ops]
  const at = (parent: string | null, name: string) => `${parent ?? ''}/${nameKey(name)}`
  const known = new Map<string, EntryRow>()
  for (const one of space.entries.values()) {
    if (one.kind === 'folder' && !one.deleted && one.seq !== null) known.set(at(one.parent, one.name), one)
  }
  return ops.map((op) => {
    if (op.t !== 'mkdir' || !heldBeside(space, op, known.get(at(op.parent, op.name)))) return op
    const own = { ...op }
    delete own.mergeable
    return own
  })
}
export function numberedApart(space: SpaceState, ops: readonly Op[]): Op[] {
  const sent = space.outbox.flatMap(({ record }) => (record.t === 'op' && record.sent ? [record.op] : []))
  const stem = (name: string) => nameKey(uncounted(name))
  const mayBeNumbered = new Set<string>()
  const named = (op: Op): string | undefined => {
    if (op.t === 'mkdir') return op.mergeable ? undefined : op.name
    if (op.t !== 'rename' && op.t !== 'move') return undefined
    const entry = space.entries.get(op.id)
    return entry?.kind === 'folder' ? (op.name ?? entry.name) : undefined
  }
  const note = (op: Op) => {
    const name = named(op)
    if (name !== undefined) mayBeNumbered.add(stem(name))
  }
  sent.forEach(note)
  return ops.map((op) => {
    if (op.t === 'mkdir' && op.mergeable && uncounted(op.name) !== op.name && mayBeNumbered.has(stem(op.name))) {
      const own = { ...op }
      delete own.mergeable
      op = own
    }
    note(op)
    return op
  })
}
export function movedAs(one: Outboxed | undefined, name: string): Change[] {
  if (one?.record.t !== 'op' || one.record.op.t !== 'move') return []
  one.record = { t: 'op', op: { name, ...one.record.op } }
  one.row = { ...one.row, op: outgoingBytes(one.record) }
  return [put('outbox', one.row)]
}
export function lastPlaced(ops: readonly Op[]): ReadonlySet<string> {
  const last = new Map<string, string>()
  const placed = new Map<string, string>()
  for (const op of ops) {
    if ('parent' in op) placed.set(op.id, op.op)
    if ('parent' in op || op.t === 'delete') last.set(op.id, op.op)
    const back = op.t === 'restore' ? placed.get(op.id) : undefined
    if (back !== undefined) last.set(op.id, back)
  }
  return new Set(last.values())
}
export function madeApart(op: Op, as: string, seen: number): Extract<Outgoing, { t: 'op' }> {
  if (op.t !== 'mkdir') return { t: 'op', op: { ...op, op: as, seen } }
  const own = { ...op, op: as, seen }
  delete own.mergeable
  return { t: 'op', op: own, sent: true }
}
export function foldedInto(space: SpaceState, mine: string, into: string): Change[] {
  const changes: Change[] = []
  for (const one of space.outbox) {
    const record = one.record
    if (record.t === 'op') {
      const op = movedOp(record.op, mine, into)
      if (op === record.op) continue
      one.record = { ...record, op }
    } else if (record.t === 'merge' && record.merge.create.parent === mine) {
      one.record = { t: 'merge', merge: { ...record.merge, create: { ...record.merge.create, parent: into } } }
    } else {
      continue
    }
    one.row = { ...one.row, op: outgoingBytes(one.record) }
    changes.push(put('outbox', one.row))
  }
  for (const entry of space.entries.values()) {
    if (entry.parent !== mine) continue
    entry.parent = into
    changes.push(put('entries', { ...entry }))
  }
  const ours = space.entries.get(mine)
  const theirs = space.entries.get(into)
  if (ours) {
    space.entries.delete(mine)
    changes.push(remove('entries', mine))
    if (!theirs) {
      const moved = { ...ours, id: into, seq: ours.seq ?? 0 }
      space.entries.set(into, moved)
      changes.push(put('entries', moved))
    } else if (!theirs.local_path) {
      theirs.local_path = ours.local_path
      changes.push(put('entries', { ...theirs }))
    } else if (ours.local_path && ours.local_path !== theirs.local_path) {
      space.emptied.add(ours.local_path)
      changes.push(put('meta', emptiedRow(space.id, space.emptied)))
    }
  }
  const positioned = movedKey(space.ordering.positions, mine, into)
  if (movedKey(space.ordering.meta, mine, into) || positioned) space.repositioned = true
  const binned = [...space.gone.values()].filter((went) => movedKey(went.paths, mine, into))
  for (const went of binned) {
    movedKey(went.hashes, mine, into)
    if (went.id === mine) went.id = into
  }
  if (binned.length) changes.push(put('meta', goneRow(space.id, space.gone)))
  space.changed()
  return changes
}
export async function emptiedGone(space: SpaceState, disk: Disk, join: (root: string, path: string) => string) {
  const full = (path: string) => join(space.row.root, path)
  for (const path of [...space.emptied]) {
    const held = disk.holds ? await disk.holds(full(path)) : null
    if (held === null || space.at(path)) {
      space.emptied.delete(path)
      continue
    }
    if (held.length) continue
    space.emptied.delete(path)
    await disk.remove(full(path), 'folder').catch(() => undefined)
    await leftBehind(space, disk, full, folderOf(path))
  }
}
