import { folderBeside, isOwnFile as carriedOwn } from '@orden/sync-core'
import { freeName, freePath, unstacked } from '@orden/markdown/paths'
import { fileMade } from './files'
import { kindOfName, type CreateOp, type MetaPatch, type MkdirOp, type EntryKind, type Op } from '@orden/sync-core'
import type { Core } from './core'
import { holdsDocument, type Shape, shapeOf, unixLines } from './kinds'
import { listedOnly } from './keeping'
import {
  folderOf,
  hiddenPath,
  joined,
  nameOf,
  type Outboxed,
  type Queued,
  rerooted,
  SEP,
  type SpaceState,
} from './places'
import { UNPROVEN } from './arrived'
import { foldedOut } from './ingest'
import { staysHere, wroteNow } from './project'
import { wordsToKeep } from './world'
import { GONE_KEPT } from './records'
import type { Absent } from '../../platform/src/api'
import type { EntryRow } from './store'

export { kindOfName }
export function freshId(random: () => number): string {
  const part = () =>
    Math.floor(random() * 0x100000000)
      .toString(16)
      .padStart(8, '0')
  return part() + part() + part() + part()
}
type Told<T> = T extends { t: 'delete' } ? never : Omit<T, 'op' | 'seen'>
export function queue(core: Core, space: SpaceState, what: Told<Op>, op = core.nextId('o')): void {
  core.queue(space, { t: 'op', op: { op, seen: space.row.cursor, ...what } as Op })
}
export function deleted(
  core: Core,
  space: SpaceState,
  id: string,
  seen: number,
  _by: 'person' | Absent,
  heard = seen,
): void {
  core.queue(space, { t: 'op', op: { op: core.nextId('o'), t: 'delete', id, seen } }, heard)
}
function queueFolder(
  core: Core,
  space: SpaceState,
  made: Pick<MkdirOp, 'id' | 'parent' | 'name'>,
  again = false,
): void {
  const alone = !again && !folderBeside(space.shown(), made)
  queue(core, space, { t: 'mkdir', ...made, ...(alone ? { mergeable: true } : {}) })
}
function folderFor(core: Core, space: SpaceState, path: string): string | null {
  const known = space.folderAt(path)
  if (known !== undefined) return known
  const parent = folderFor(core, space, folderOf(path))
  const id = freshId(() => core.world.random())
  const name = nameOf(path)
  space.add(entryRow(space, id, 'folder', parent, name, path))
  queueFolder(core, space, { id, parent, name })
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
export interface Ready {
  what: Made
  kind: EntryKind
  text: string
  digest: string
  bytes: Pick<EntryRow, 'written_hash' | 'size'> | null
}
export async function readied(core: Core, space: SpaceState, what: Made): Promise<Ready | null> {
  if (hiddenPath(what.path) || !(await space.disk.here())) return null
  const text = unixLines(what.text ?? '')
  const kind = what.folder ? 'folder' : (what.kind ?? kindOfName(nameOf(what.path)))
  const bytes = kind === 'file' ? await fileMade(core, space, what.path) : null
  if (kind === 'file' && !bytes) return null
  return { what, kind, text, digest: await core.world.digest(text), bytes }
}
export async function made(core: Core, space: SpaceState, what: Made): Promise<string | null> {
  const ready = await readied(core, space, what)
  return ready && makes(core, space, ready)
}
function worded(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  shape: Shape,
  text: string,
  digest: string,
  words = text,
): void {
  const doc = core.made(entry.id, shape, 1)
  doc.becomes('', text)
  doc.becomes(text, words)
  wroteNow(core, space, entry, text, digest)
}
function creating({ id, parent, name, kind }: EntryRow, mergeable?: string): Omit<CreateOp, 'op' | 'seen'> {
  const text = mergeable ?? (parent === null && carriedOwn(name) ? '' : undefined)
  const made = { t: 'create', id, kind: kind as CreateOp['kind'], parent, name } as const
  return text === undefined ? made : { ...made, mergeable: { text } }
}
export function makes(core: Core, space: SpaceState, { what, kind, text, digest, bytes }: Ready, words = text): string {
  const parent = folderFor(core, space, folderOf(what.path))
  const name = nameOf(what.path)
  const id = what.id ?? freshId(() => core.world.random())
  const entry = { ...entryRow(space, id, kind, parent, name, what.path), ...bytes }
  space.add(entry)
  const again = what.id !== undefined
  if (what.folder) queueFolder(core, space, { id, parent, name }, again)
  else {
    const hash = bytes?.written_hash
    const op = { ...creating(entry, what.mergeable), ...(hash ? { hash } : {}) }
    queue(core, space, op, again ? undefined : `${id}.c`)
  }
  if (space.row.role === 'read') staysHere(core, entry)
  const shape = shapeOf(kind)
  if (shape) worded(core, space, entry, shape, text, digest, words)
  return id
}
export function mergeableAfter(space: SpaceState, entry: EntryRow, text: string): void {
  for (const { one, op, sent } of space.ops(entry.id)) {
    if (sent || op.t !== 'create') continue
    space.reword(one, { t: 'op', op: { ...op, mergeable: { text } } })
    return
  }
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
export function moved(core: Core, space: SpaceState, from: string, to: string): void {
  const entry = space.knownAt(from)
  if (!entry) {
    carried(space, from, to)
    return
  }
  const parent = folderFor(core, space, folderOf(to))
  carried(space, from, to)
  placing(core, space, entry, parent, keptName(space, entry, from, to))
}
export function keptName(space: SpaceState, entry: EntryRow, from: string, to: string): string {
  const had = space.shown().entries.get(entry.id)?.name
  const name = nameOf(to)
  const taken = (one: string) => {
    const path = joined(folderOf(to), one)
    return heldByAnother(space, path, entry) || space.wantedAt(path).some((id) => id !== entry.id)
  }
  const free = entry.kind === 'folder' ? freeName : freePath
  return had !== undefined && (free(nameOf(from), taken) === name || placedAs(space, entry.id, name)) ? had : name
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
): void {
  placing(core, space, entry, folderFor(core, space, folderOf(to)), name)
}
export function carried(space: SpaceState, from: string, to: string): void {
  space.carries(atOrUnder(space, from), from, to)
}
function placing(core: Core, space: SpaceState, entry: EntryRow, parent: string | null, name: string): void {
  const { id } = entry
  const shown = space.shown().entries.get(id)
  const renames = shown?.name !== name
  if (shown?.parent !== parent) queue(core, space, { t: 'move', id, parent, ...(renames ? { name } : {}) })
  else if (renames) queue(core, space, { t: 'rename', id, name })
}
export function placed(core: Core, space: SpaceState, places: ReadonlyMap<string, string>): void {
  for (const [id, pos] of places) queue(core, space, { t: 'place', id, pos })
  if (places.size) space.reorders += 1
}
export function described(core: Core, space: SpaceState, patches: ReadonlyMap<string, MetaPatch>): void {
  for (const [id, meta] of patches) queue(core, space, { t: 'meta', id, meta })
  if (patches.size) space.reorders += 1
}
export function dropUnmade(core: Core, space: SpaceState): void {
  for (const { id, seq, local_path, deleted } of [...space.entries.values()]) {
    if (seq !== null || local_path || deleted) continue
    if ([...space.gone.values()].some((went) => went.paths.has(id))) continue
    const merges = ({ record }: Outboxed) =>
      record.t === 'merge' && (record.merge.mine === id || record.merge.into === id)
    if (space.ops(id).length || space.outbox.some(merges)) continue
    core.drop(space, id)
  }
}
export function unsynced(core: Core, space: SpaceState, entry: EntryRow): void {
  space.put(entry, { local_path: '' })
  core.letGo(entry.id)
  if (entry.kind !== 'folder') core.discard(entry.id)
  deleted(core, space, entry.id, space.row.cursor, 'person')
}
function inside(space: SpaceState, folder: string): EntryRow[] {
  const holds = (id: string | null, depth = 0): boolean => {
    if (id === null || depth > space.entries.size) return false
    if (id === folder) return true
    return holds(space.entries.get(id)?.parent ?? null, depth + 1)
  }
  return [...space.entries.values()].filter((one) => !one.deleted && one.id !== folder && holds(one.parent))
}
function fileShows(core: Core, space: SpaceState, entry: EntryRow): boolean {
  const { behind, pulled } = core.numbers.get(entry.id) ?? {}
  if (entry.local_path && (behind || (entry.file_key ?? entry.written_hash) !== entry.written_hash)) return false
  const known = core.wanted(space.id).get(entry.id)
  if (!known || listedOnly(core, space, entry)) return true
  return pulled !== undefined && known.docSeq <= pulled
}
export function removed(core: Core, space: SpaceState, path: string, by: 'person' | Absent, back?: string): void {
  const entry = space.knownAt(path)
  if (!entry) return
  const gone = atOrUnder(space, path)
  let heard = space.row.cursor
  let read = heard
  const under = new Set([...gone, ...inside(space, entry.id)])
  const ids = new Set([...under].map((one) => one.id))
  const shown = space.shown().entries
  const shownIn = (id: string | null, depth = 0): boolean =>
    id !== null && depth <= shown.size && (id === entry.id || shownIn(shown.get(id)?.parent ?? null, depth + 1))
  for (const { one, op } of space.ops()) {
    if (op.t !== 'delete' || (!ids.has(op.id) && !shownIn(op.id))) continue
    heard = Math.min(heard, one.row.seen)
    read = Math.min(read, op.seen)
  }
  for (const one of under) {
    if (!fileShows(core, space, one)) read = 0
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
  space.goneChanged()
  const going = new Set(gone.map((one) => one.id))
  space.unqueue(space.outbox.filter(({ record }) => record.t === 'merge' && going.has(record.merge.mine)))
  for (const one of gone) {
    space.put(one, { local_path: '' })
    if (one.kind !== 'folder') core.bin(one.id)
    core.letGo(one.id)
  }
  untied(core, space, pruned)
  deleted(core, space, entry.id, Math.min(heard, read), by, heard)
}
function untied(core: Core, space: SpaceState, ids: Iterable<string>): void {
  for (const id of ids) {
    if (!core.binned.has(id) || [...space.gone.values()].some((went) => went.paths.has(id))) continue
    core.forget(id)
  }
}
function here(entry: EntryRow): boolean {
  return entry.local_path !== ''
}
function heldByAnother(space: SpaceState, path: string, entry: EntryRow): boolean {
  const holder = space.heldAt(path)
  return holder !== null && holder !== entry
}
function unsent(space: SpaceState, id: string): boolean {
  const deletes = space.ops(id).find(({ op, sent }) => !sent && op.t === 'delete')
  if (deletes) space.unqueue([deletes.one])
  return !!deletes
}
function itself(space: SpaceState, id: string, name: string): void {
  for (const { one, op, sent } of space.ops(id)) {
    if (sent || !('name' in op)) continue
    const named = { ...op, name }
    if (named.t === 'mkdir') delete named.mergeable
    space.reword(one, { t: 'op', op: named })
  }
}
export async function restored(core: Core, space: SpaceState, key: string, path: string): Promise<boolean> {
  const went = space.gone.get(key)
  if (!went || !(await space.disk.here())) return false
  const { id, paths: was, hashes } = went
  const top = space.entries.get(id)
  if (!top || heldByAnother(space, path, top)) return false
  const back: { entry: EntryRow; at: string }[] = []
  const from = was.get(id)
  if (from !== undefined) {
    for (const [one, at] of was) {
      const entry = space.entries.get(one)
      if (entry) back.push({ entry, at: rerooted(at, from, path) })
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
  const above = space.heldAt(folderOf(path))
  const still = [...(above ? [above.id] : []), ...back.map(({ entry }) => entry.id)]
  const folds = await space.placing(still, async () => {
    const found = new Map<EntryRow, Ready | null | undefined>()
    const stands = new Set<EntryRow>()
    for (const { entry, at } of back) {
      const own = space.full(entry.local_path)
      if (here(entry) && (await space.disk.lies(own)) && !(await space.disk.folder(own))) stands.add(entry)
      found.set(entry, await lying(core, space, entry, at))
    }
    const free = (entry: EntryRow, at: string) => found.get(entry) !== undefined && !heldByAnother(space, at, entry)
    if (!here(top) && !free(top, path)) return null
    const taken: EntryRow[] = []
    for (const { entry, at } of back) {
      const ready = free(entry, at) ? found.get(entry) : undefined
      if (!here(entry)) {
        if (ready !== undefined && takenUp(core, space, entry, at, ready, hashes.get(entry.id))) taken.push(entry)
        continue
      }
      queue(core, space, { t: 'restore', id: entry.id })
      if (!ready || space.heldAt(at)) continue
      const hash = ready.bytes?.written_hash ?? ready.digest
      if (entry.kind === 'folder') space.emptied.set(at, true)
      else if (stands.has(entry) && hash === hashes.get(entry.id)) space.keeping.going.set(at, hash)
      else makes(core, space, ready)
    }
    for (let up = folderOf(path); up && !space.heldAt(up); up = folderOf(up)) space.emptied.set(up, true)
    if (space.gone.delete(key)) space.goneChanged()
    untied(core, space, was.keys())
    return taken
  })
  if (!folds) return false
  for (const entry of folds) {
    if (await core.doc(entry.id)) await foldedOut(core, space, entry)
    else core.wanted(space.id).set(entry.id, { docSeq: 0, epoch: core.epochs.get(entry.id) ?? 1 })
  }
  return true
}
async function lying(core: Core, space: SpaceState, entry: EntryRow, path: string): Promise<Ready | null | undefined> {
  const [full, kind] = [space.full(path), entry.kind as EntryKind]
  const kept = holdsDocument(kind) ? await wordsToKeep(space.disk, full) : (await space.disk.lies(full)) && {}
  if (!kept) return undefined
  if (kind === 'file' && entry.seq !== null && !here(entry)) return null
  return await readied(core, space, {
    path,
    folder: kind === 'folder',
    kind,
    ...(here(entry) ? {} : { id: entry.id }),
    ...(kept.text === undefined ? {} : { text: kept.text }),
  })
}
function takenUp(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  at: string,
  ready: Ready | null,
  left = entry.written_hash,
): boolean {
  const { id } = entry
  const document = holdsDocument(entry.kind)
  const never = entry.seq === null && !space.makes(id)
  if (never && !(core.binned.has(id) && ready?.what.text !== undefined)) {
    if (ready) makes(core, space, ready)
    return false
  }
  if (left === entry.written_hash) space.put(entry, { local_path: at })
  else if (ready?.digest === left) wroteNow(core, space, entry, ready.text, left, at)
  else space.put(entry, { local_path: at, written_hash: UNPROVEN })
  if (entry.kind === 'file') core.touched.add(id)
  const unmade = space.makes(id, true)
  const shape = unmade && !core.hasDoc(id) ? shapeOf(entry.kind) : null
  const folded = unmade && unsent(space, id)
  if (folded) itself(space, id, nameOf(at))
  const deleting = space.ops().some(({ op }) => op.t === 'delete')
  if (never) {
    space.put(entry, { parent: folderFor(core, space, folderOf(at)), name: nameOf(at) })
    queue(core, space, creating(entry))
  } else if (!folded || deleting || space.shown().entries.get(id)?.deleted !== false)
    queue(core, space, { t: 'restore', id })
  if (shape && ready) worded(core, space, entry, shape, ready.text, ready.digest)
  return document && !shape
}
const naming = ({ op, sent }: Queued) => !sent && 'name' in op
export function unstackedNames(core: Core, space: SpaceState): void {
  if (space.row.role === 'read') return
  const named = new Set(space.ops().flatMap((one) => (naming(one) ? [one.op.id] : [])))
  for (const entry of space.shown().entries.values()) {
    if (entry.deleted || space.unstacked.has(entry.id) || !space.entries.has(entry.id) || !named.has(entry.id)) continue
    const name = unstacked(entry.name)
    if (name === entry.name) continue
    space.unstacked.add(entry.id)
    queue(core, space, { t: 'rename', id: entry.id, name })
  }
}
