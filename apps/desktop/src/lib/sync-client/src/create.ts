import { isOwnFile as carriedOwn } from '@orden/sync-core'
import { freePath, unstacked } from '@orden/markdown/paths'
import { fileMade } from './files'
import { inForeignCopy, kindOfName, type MetaPatch, type EntryKind, type Op } from '@orden/sync-core'
import type { Core } from './core'
import { type Doc, MINE } from './docs'
import { holdsDocument, shapeOf, turn, unixLines } from './kinds'
import { folderOf, hiddenPath, joined, leftBehind, nameOf, SEP, type SpaceState } from './places'
import { foldedOut } from './ingest'
import { project, wrote } from './project'
import { wordsToKeep } from './world'
import { GONE_KEPT, goneRow, outgoingBytes } from './records'
import type { Absent } from '../../platform/src/api'
import { put, remove, type Change, type EntryRow } from './store'

export { kindOfName }
function freshId(core: Core): string {
  let out = ''
  for (let part = 0; part < 4; part += 1) {
    out += Math.floor(core.world.random() * 0x100000000)
      .toString(16)
      .padStart(8, '0')
  }
  return out
}
type Kept = Exclude<Op, { t: 'delete' }>
function queueAny(core: Core, space: SpaceState, op: Op): Change[] {
  const { one, change } = core.outgoing(space, { t: 'op', op }, op.seen)
  space.queue(one)
  return [change, core.counterRow()]
}
const queue: (core: Core, space: SpaceState, op: Kept) => Change[] = queueAny
export function deleted(core: Core, space: SpaceState, id: string, seen: number, _by: 'person' | Absent): Change[] {
  return queueAny(core, space, { op: core.nextId('o'), t: 'delete', id, seen })
}
function folderFor(core: Core, space: SpaceState, path: string, changes: Change[]): string | null {
  const known = space.folderAt(path)
  if (known !== undefined) return known
  const parent = folderFor(core, space, folderOf(path), changes)
  const id = freshId(core)
  const name = nameOf(path)
  space.entries.set(id, entryRow(space, id, 'folder', parent, name, path))
  changes.push(put('entries', entryRow(space, id, 'folder', parent, name, path)))
  changes.push(
    ...queue(core, space, {
      op: core.nextId('o'),
      t: 'mkdir',
      id,
      parent,
      name,
      seen: space.row.cursor,
      mergeable: true,
    }),
  )
  return id
}
function entryRow(
  space: SpaceState,
  id: string,
  kind: EntryKind,
  parent: string | null,
  name: string,
  path: string,
): EntryRow {
  return {
    id,
    space_id: space.id,
    kind,
    parent,
    name,
    local_path: path,
    file_key: null,
    written_hash: null,
    mtime: null,
    size: null,
    seq: null,
    deleted: false,
  }
}
export interface Made {
  path: string
  folder: boolean
  text?: string
  mergeable?: string
  id?: string
  kind?: EntryKind
}
export async function made(core: Core, space: SpaceState, what: Made): Promise<{ id: string; changes: Change[] }> {
  if (inForeignCopy(what.path) || hiddenPath(what.path) || !(await space.disk.here()))
    return { id: freshId(core), changes: [] }
  const changes: Change[] = []
  const parent = folderFor(core, space, folderOf(what.path), changes)
  const name = nameOf(what.path)
  const kind: EntryKind = what.folder ? 'folder' : (what.kind ?? kindOfName(name))
  const id = what.id ?? freshId(core)
  const entry = entryRow(space, id, kind, parent, name, what.path)
  const bytes = kind === 'file' ? await fileMade(core, space, entry) : null
  if (kind === 'file' && !bytes) return { id, changes }
  space.entries.set(id, entry)
  const seen = space.row.cursor
  const op: Kept = what.folder
    ? {
        op: core.nextId('o'),
        t: 'mkdir',
        id,
        parent,
        name,
        seen,
        ...(what.id === undefined ? { mergeable: true } : {}),
      }
    : {
        op: what.id === undefined ? `${id}.c` : core.nextId('o'),
        t: 'create',
        id,
        kind: kind as Exclude<EntryKind, 'folder'>,
        parent,
        name,
        seen,
      }
  const mergeable = what.mergeable ?? (parent === null && carriedOwn(name) ? '' : undefined)
  if (op.t === 'create' && mergeable !== undefined) op.mergeable = { text: mergeable }
  if (op.t === 'create' && bytes) op.hash = bytes.hash
  changes.push(...queue(core, space, op))
  const shape = shapeOf(kind)
  if (shape) {
    const doc = core.made(id, shape, 1)
    const text = what.text ?? ''
    if (text) doc.write((live) => turn(shape, live, '', text, MINE))
    doc.flush()
    changes.push(...core.docChanges(doc))
    changes.push(...(await wrote(core, entry, text)))
  } else {
    changes.push(put('entries', { ...entry }))
  }
  return { id, changes }
}
export function mergeableAfter(space: SpaceState, entry: EntryRow, text: string): Change[] {
  const one = space.outbox.find(
    (op) => op.record.t === 'op' && !op.record.sent && op.record.op.t === 'create' && op.record.op.id === entry.id,
  )
  if (one?.record.t !== 'op' || one.record.op.t !== 'create') return []
  one.record = { t: 'op', op: { ...one.record.op, mergeable: { text } } }
  one.row = { ...one.row, op: outgoingBytes(one.record) }
  return [put('outbox', one.row)]
}
export function atOrUnder(space: SpaceState, path: string): EntryRow[] {
  const key = space.key(path)
  const inside = space.key(`${path}${SEP}`)
  return [...space.entries.values()].filter((entry) => {
    if (!entry.local_path) return false
    const at = space.key(entry.local_path)
    return at === key || at.startsWith(inside)
  })
}
export function moved(core: Core, space: SpaceState, from: string, to: string): Change[] {
  const entry = space.at(from)
  if (!entry) return []
  if (inForeignCopy(to) && !inForeignCopy(from)) return []
  const changes: Change[] = []
  const parent = folderFor(core, space, folderOf(to), changes)
  changes.push(...carried(space, from, to))
  changes.push(...placing(core, space, entry, parent, keptName(space, entry, from, to)))
  space.changed()
  return changes
}
function keptName(space: SpaceState, entry: EntryRow, from: string, to: string): string {
  const had = space.shown().entries.get(entry.id)?.name
  const name = nameOf(to)
  return had !== undefined && (nameOf(from) === name || placedAs(space, entry.id, name)) ? had : name
}
function placedAs(space: SpaceState, id: string, name: string): boolean {
  const placed = space.paths().get(id)
  return placed !== undefined && nameOf(placed) === name
}
export function intended(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  to: string,
  name = keptName(space, entry, entry.local_path, to),
): Change[] {
  const changes: Change[] = []
  const parent = folderFor(core, space, folderOf(to), changes)
  changes.push(...placing(core, space, entry, parent, name))
  space.changed()
  return changes
}
export function carried(space: SpaceState, from: string, to: string): Change[] {
  const changes: Change[] = []
  for (const one of atOrUnder(space, from)) {
    one.local_path = `${to}${one.local_path.slice(from.length)}`
    changes.push(put('entries', { ...one }))
  }
  space.changed()
  return changes
}
function placing(core: Core, space: SpaceState, entry: EntryRow, parent: string | null, name: string): Change[] {
  const seen = space.row.cursor
  const shown = space.shown().entries.get(entry.id)
  if (shown?.parent === parent) {
    if (shown.name === name) return []
    return queue(core, space, { op: core.nextId('o'), t: 'rename', id: entry.id, name, seen })
  }
  const op: Kept = { op: core.nextId('o'), t: 'move', id: entry.id, parent, seen }
  if (shown?.name !== name) op.name = name
  return queue(core, space, op)
}
export function placed(core: Core, space: SpaceState, places: ReadonlyMap<string, string>): Change[] {
  const changes: Change[] = []
  for (const [id, pos] of places) {
    changes.push(...queue(core, space, { op: core.nextId('o'), t: 'place', id, pos, seen: space.row.cursor }))
  }
  if (places.size) core.reorders += 1
  space.changed()
  return changes
}
export function described(core: Core, space: SpaceState, patches: ReadonlyMap<string, MetaPatch>): Change[] {
  const changes: Change[] = []
  for (const [id, meta] of patches) {
    changes.push(...queue(core, space, { op: core.nextId('o'), t: 'meta', id, meta, seen: space.row.cursor }))
  }
  if (patches.size) core.reorders += 1
  space.changed()
  return changes
}
export function dropUnmade(core: Core, space: SpaceState, ids: Iterable<string>): Change[] {
  const changes: Change[] = []
  for (const id of ids) {
    const entry = space.entries.get(id)
    if (entry?.seq !== null || entry.local_path || entry.deleted) continue
    if ([...space.gone.values()].some((went) => went.paths.has(id))) continue
    const named = space.outbox.some(({ record }) =>
      record.t === 'op'
        ? record.op.id === id
        : record.t === 'merge' && (record.merge.mine === id || record.merge.into === id),
    )
    if (named) continue
    space.entries.delete(id)
    changes.push(remove('entries', id), ...core.forgetChanges(id))
  }
  return changes
}
export function unsynced(core: Core, space: SpaceState, entry: EntryRow): Change[] {
  const changes: Change[] = []
  if (entry.local_path) {
    entry.local_path = ''
    changes.push(put('entries', { ...entry }))
  }
  changes.push(...core.letGoChanges(entry.id))
  if (entry.kind !== 'folder') changes.push(...core.forgetChanges(entry.id))
  changes.push(...deleted(core, space, entry.id, space.row.cursor, 'person'))
  space.changed()
  return changes
}
function inside(space: SpaceState, folder: string): EntryRow[] {
  const holds = (id: string | null, depth = 0): boolean => {
    if (id === null || depth > space.entries.size) return false
    if (id === folder) return true
    return holds(space.entries.get(id)?.parent ?? null, depth + 1)
  }
  return [...space.entries.values()].filter((one) => !one.deleted && one.id !== folder && holds(one.parent))
}
export function removed(core: Core, space: SpaceState, path: string, by: 'person' | Absent, back?: string): Change[] {
  const entry = space.at(path)
  if (!entry) return []
  const changes: Change[] = []
  const gone = atOrUnder(space, path)
  let seen = space.row.cursor
  const wanted = core.wanted(space.id)
  const deleting = new Map<string, number>()
  for (const { record } of space.outbox) {
    if (record.t === 'op' && record.op.t === 'delete') {
      deleting.set(record.op.id, Math.min(record.op.seen, deleting.get(record.op.id) ?? record.op.seen))
    }
  }
  const shown = space.shown().entries
  const shownIn = (id: string | null, depth = 0): boolean =>
    id !== null && depth <= shown.size && (id === entry.id || shownIn(shown.get(id)?.parent ?? null, depth + 1))
  for (const [id, at] of deleting) if (shownIn(id)) seen = Math.min(seen, at)
  for (const one of new Set([...gone, ...inside(space, entry.id)])) {
    seen = Math.min(seen, deleting.get(one.id) ?? seen)
    if (!wanted.has(one.id)) continue
    if (space.keepsFew && !core.hasDoc(one.id)) continue
    seen = Math.min(seen, core.numbers.get(one.id)?.pulled ?? 0)
  }
  const key = back ?? entry.id
  space.gone.delete(key)
  const paths = new Map(gone.map((one) => [one.id, one.local_path]))
  const hashes = new Map(gone.flatMap((one) => (one.written_hash ? [[one.id, one.written_hash] as const] : [])))
  const went = { id: entry.id, paths, hashes }
  space.gone.set(key, back === undefined ? went : { ...went, back })
  const pruned: string[] = []
  for (const old of [...space.gone.keys()].slice(0, Math.max(0, space.gone.size - GONE_KEPT))) {
    pruned.push(...(space.gone.get(old)?.paths.keys() ?? []))
    space.gone.delete(old)
  }
  changes.push(put('meta', goneRow(space.id, space.gone)))
  const going = new Set(gone.map((one) => one.id))
  const joining = space.outbox.filter(({ record }) => record.t === 'merge' && going.has(record.merge.mine))
  space.outbox = space.outbox.filter((one) => !joining.includes(one))
  changes.push(...joining.map((one) => remove('outbox', one.row.op_id)))
  for (const one of gone) {
    one.local_path = ''
    changes.push(put('entries', { ...one }))
    if (one.kind !== 'folder') changes.push(...core.binChanges(one.id))
    changes.push(...core.letGoChanges(one.id))
  }
  for (const id of pruned) {
    const binned = core.binned.has(id) && ![...space.gone.values()].some((went) => went.paths.has(id))
    if (binned) changes.push(...core.forgetChanges(id))
  }
  changes.push(...deleted(core, space, entry.id, seen, by))
  changes.push(...dropUnmade(core, space, pruned))
  space.changed()
  return changes
}
function here(entry: EntryRow): boolean {
  return entry.local_path !== ''
}
function heldByAnother(space: SpaceState, path: string, entry: EntryRow): boolean {
  const holder = space.at(path)
  return holder !== null && holder !== entry
}
function making(space: SpaceState, id: string, unsent = false): boolean {
  return space.outbox.some(
    (one) =>
      one.record.t === 'op' &&
      one.record.op.id === id &&
      (one.record.op.t === 'create' || one.record.op.t === 'mkdir') &&
      !(unsent && one.record.sent),
  )
}
export function unsent(space: SpaceState, id: string, changes: Change[]): boolean {
  const one = space.outbox.find(
    (op) => op.record.t === 'op' && !op.record.sent && op.record.op.t === 'delete' && op.record.op.id === id,
  )
  if (!one) return false
  space.outbox = space.outbox.filter((other) => other !== one)
  changes.push(remove('outbox', one.row.op_id))
  space.changed()
  return true
}
function itself(space: SpaceState, id: string, changes: Change[]): void {
  for (const one of space.outbox) {
    if (one.record.t !== 'op' || one.record.sent || one.record.op.t !== 'mkdir' || one.record.op.id !== id) continue
    const op = { ...one.record.op }
    delete op.mergeable
    one.record = { t: 'op', op }
    one.row = { ...one.row, op: outgoingBytes(one.record) }
    changes.push(put('outbox', one.row))
  }
}
export async function restored(core: Core, space: SpaceState, key: string, asked: string): Promise<Change[] | null> {
  const went = space.gone.get(key)
  if (!went || !(await space.disk.here())) return null
  const { id, paths: was, hashes } = went
  const top = space.entries.get(id)
  if (!top) return null
  const live = space.shown().entries.get(id)?.deleted === false
  const path = live && !here(top) ? await ownPlace(core, space, id, asked) : asked
  if (heldByAnother(space, path, top)) return null
  const back: { entry: EntryRow; at: string }[] = []
  const from = was.get(id)
  if (from !== undefined) {
    for (const [one, at] of was) {
      const entry = space.entries.get(one)
      if (entry) {
        back.push({ entry, at: `${path}${at.slice(from.length)}` })
      }
    }
    back.sort((a, b) => a.at.split(SEP).length - b.at.split(SEP).length)
  } else if (here(top)) {
    back.push({ entry: top, at: path })
  } else {
    const walk = (entry: EntryRow, at: string, depth: number) => {
      back.push({ entry, at })
      if (entry.kind !== 'folder' || depth > space.entries.size) return
      for (const one of space.entries.values()) {
        if (one.parent !== entry.id || one.local_path) continue
        walk(one, joined(at, space.spelled(one.name)), depth + 1)
      }
    }
    walk(top, path, 0)
  }
  const stays = here(top)
  const changes: Change[] = []
  const full = (at: string) => core.world.join(space.row.root, at)
  const copies: { at: string; home: string; kind: EntryKind }[] = []
  const carried: string[] = []
  const homeOf = (at: string) => {
    for (const copy of copies) {
      if (space.key(at).startsWith(space.key(`${copy.at}${SEP}`))) {
        return `${copy.home}${at.slice(copy.at.length)}`
      }
    }
    return at
  }
  for (const { entry, at: copy } of back) {
    if (here(entry)) {
      if (space.key(entry.local_path) !== space.key(copy) && !space.at(copy)) {
        copies.push({ at: copy, home: entry.local_path, kind: entry.kind as EntryKind })
      }
      const seen = space.row.cursor
      changes.push(...queue(core, space, { op: core.nextId('o'), t: 'restore', id: entry.id, seen }))
      continue
    }
    let at = homeOf(copy)
    if (at !== copy && !carried.some((folder) => space.key(at).startsWith(space.key(`${folder}${SEP}`)))) {
      if (!(await space.disk.exists(full(copy)))) continue
      if (heldByAnother(space, at, entry) || (await space.disk.exists(full(at)))) {
        if (entry.kind === 'folder') continue
        at = await spare(space, full, at, (one) => space.disk.exists(one))
      }
      try {
        await space.disk.mkdir(full(folderOf(at)))
        await space.disk.move(full(copy), full(at), entry.kind === 'folder' ? 'folder' : 'file')
      } catch {
        continue
      }
      if (entry.kind === 'folder') carried.push(at)
      await leftBehind(space, space.disk, full, folderOf(copy))
    }
    if (heldByAnother(space, at, entry) || !(await space.disk.exists(full(at)))) {
      if (entry === top) return null
      continue
    }
    if (entry.seq === null && !making(space, entry.id)) {
      const kept = holdsDocument(entry.kind) ? await wordsToKeep(space.disk, core.world.join(space.row.root, at)) : {}
      if (kept === null) continue
      const text = kept.text
      const again = await made(core, space, {
        path: at,
        folder: entry.kind === 'folder',
        id: entry.id,
        kind: entry.kind as EntryKind,
        ...(text === undefined ? {} : { text }),
      })
      changes.push(...again.changes)
      continue
    }
    entry.local_path = at
    changes.push(put('entries', { ...entry }))
    if (entry.kind === 'file') core.touched.add(entry.id)
    const kept = await core.unbinned(entry.id)
    if (kept) {
      const since = await movedOn(core, space, entry, kept.doc, hashes.get(entry.id))
      changes.push(...kept.changes, ...(since ?? (await foldedOut(core, space, entry))))
    } else if (holdsDocument(entry.kind)) {
      const doc = await core.doc(entry.id)
      if (!doc) core.wanted(space.id).set(entry.id, { docSeq: 0, epoch: core.epochs.get(entry.id) ?? 1 })
      const seen = await space.disk.look(core.world.join(space.row.root, at))
      if (seen.kind === 'text') changes.push(...(await wrote(core, entry, seen.text)))
      if (doc) changes.push(...(await project(core, space, entry, doc)))
    }
    if (making(space, entry.id, true)) {
      const folded = unsent(space, entry.id, changes)
      if (folded) itself(space, entry.id, changes)
      const shape = shapeOf(entry.kind)
      if (shape && !core.hasDoc(entry.id)) {
        const text = (await wordsToKeep(space.disk, core.world.join(space.row.root, at)))?.text ?? ''
        const doc = core.made(entry.id, shape, 1)
        if (text) doc.write((live) => turn(shape, live, '', text, MINE))
        doc.flush()
        changes.push(...core.docChanges(doc), ...(await wrote(core, entry, text)))
      }
      const deleting = space.outbox.some(({ record }) => record.t === 'op' && record.op.t === 'delete')
      if (folded && !deleting && space.shown().entries.get(entry.id)?.deleted === false) continue
    }
    const seen = space.row.cursor
    changes.push(...queue(core, space, { op: core.nextId('o'), t: 'restore', id: entry.id, seen }))
  }
  for (const copy of copies) {
    if (homeOf(copy.at) !== copy.at) continue
    const seen = await space.disk.look(full(copy.at))
    if (seen.kind === 'gone') continue
    await space.disk.remove(full(copy.at), copy.kind === 'folder' ? copy.kind : seen).catch(() => undefined)
    await leftBehind(space, space.disk, full, folderOf(copy.at))
  }
  const now = space.shown().entries.get(id)
  const name = nameOf(path)
  if (
    !stays &&
    !live &&
    now &&
    !now.deleted &&
    space.key(space.spelled(now.name)) !== space.key(name) &&
    !placedAs(space, id, name)
  ) {
    const seen = space.row.cursor
    changes.push(...queue(core, space, { op: core.nextId('o'), t: 'rename', id, name, seen }))
  }
  if (space.gone.delete(key)) changes.push(put('meta', goneRow(space.id, space.gone)))
  space.changed()
  return changes
}
async function spare(
  space: SpaceState,
  full: (at: string) => string,
  path: string,
  exists: (path: string) => Promise<boolean>,
): Promise<string> {
  const tried = new Set<string>()
  for (;;) {
    const one = freePath(path, (at) => tried.has(space.key(at)) || space.at(at) !== null)
    if (!(await exists(full(one)))) return one
    tried.add(space.key(one))
  }
}
async function movedOn(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  doc: Doc,
  went: string | undefined,
): Promise<Change[] | null> {
  const seen = await space.disk.look(core.world.join(space.row.root, entry.local_path))
  if (went === undefined || seen.kind !== 'text') return null
  const text = seen.text
  if (went === entry.written_hash && (await core.world.digest(unixLines(text))) !== went) return null
  return [...(await wrote(core, entry, text)), ...(await project(core, space, entry, doc))]
}
async function ownPlace(core: Core, space: SpaceState, id: string, asked: string): Promise<string> {
  const want = space.placeOf(id)
  if (want === undefined || space.key(want) === space.key(asked) || space.at(want)) return asked
  const full = (at: string) => core.world.join(space.row.root, at)
  if (await space.disk.exists(full(want))) return asked
  if (folderOf(want) && !(await space.disk.exists(full(folderOf(want))))) return asked
  try {
    await space.disk.move(full(asked), full(want), space.entries.get(id)?.kind === 'folder' ? 'folder' : 'file')
  } catch {
    return asked
  }
  await leftBehind(space, space.disk, full, folderOf(asked))
  return want
}
function naming(space: SpaceState, id: string): boolean {
  return space.outbox.some(
    ({ record }) =>
      record.t === 'op' &&
      !record.sent &&
      record.op.id === id &&
      ['create', 'mkdir', 'rename', 'move'].includes(record.op.t),
  )
}
const unstacking = new WeakMap<SpaceState, Set<string>>()
export function unstackedNames(core: Core, space: SpaceState): Change[] {
  if (space.row.role === 'read') return []
  const tried = unstacking.get(space) ?? new Set<string>()
  unstacking.set(space, tried)
  const changes: Change[] = []
  for (const entry of space.shown().entries.values()) {
    if (entry.deleted || tried.has(entry.id) || !space.entries.has(entry.id) || !naming(space, entry.id)) continue
    const name = unstacked(entry.name)
    if (name === entry.name) continue
    tried.add(entry.id)
    const seen = space.row.cursor
    changes.push(...queue(core, space, { op: core.nextId('o'), t: 'rename', id: entry.id, name, seen }))
  }
  if (changes.length) space.changed()
  return changes
}
