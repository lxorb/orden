import { isOwnFile as carriedOwn } from '@orden/sync-core'
import { freePath, unstacked } from '@orden/markdown/paths'
import { fileMade } from './files'
import { inForeignCopy, kindOfName, type MetaPatch, type EntryKind, type Op } from '@orden/sync-core'
import type { Core } from './core'
import { type Doc, MINE } from './docs'
import { holdsDocument, type Shape, shapeOf, turn, unixLines } from './kinds'
import { folderOf, hiddenPath, joined, leftBehind, nameOf, SEP, type SpaceState } from './places'
import type { RootDisk } from './root-disk'
import { foldedOut } from './ingest'
import { project, wrote, wroteNow } from './project'
import { wordsToKeep } from './world'
import { GONE_KEPT } from './records'
import type { Absent } from '../../platform/src/api'
import type { EntryRow } from './store'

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
function queue(core: Core, space: SpaceState, op: Kept): void {
  core.queue(space, { t: 'op', op }, op.seen)
}
export function deleted(core: Core, space: SpaceState, id: string, seen: number, _by: 'person' | Absent): void {
  core.queue(space, { t: 'op', op: { op: core.nextId('o'), t: 'delete', id, seen } }, seen)
}
function folderFor(core: Core, space: SpaceState, path: string): string | null {
  const known = space.folderAt(path)
  if (known !== undefined) return known
  const parent = folderFor(core, space, folderOf(path))
  const id = freshId(core)
  const name = nameOf(path)
  space.add(entryRow(space, id, 'folder', parent, name, path))
  const seen = space.row.cursor
  queue(core, space, { op: core.nextId('o'), t: 'mkdir', id, parent, name, seen, mergeable: true })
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
  if (inForeignCopy(what.path) || hiddenPath(what.path) || !(await space.disk.here())) return null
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
  if (text) doc.write((live) => turn(shape, live, '', text, MINE))
  if (words !== text) doc.write((live) => turn(shape, live, text, words, MINE))
  doc.flush()
  wroteNow(core, space, entry, text, digest)
}
export function makes(core: Core, space: SpaceState, { what, kind, text, digest, bytes }: Ready, words = text): string {
  const parent = folderFor(core, space, folderOf(what.path))
  const name = nameOf(what.path)
  const id = what.id ?? freshId(core)
  const entry = { ...entryRow(space, id, kind, parent, name, what.path), ...bytes }
  space.add(entry)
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
  if (op.t === 'create' && bytes?.written_hash) op.hash = bytes.written_hash
  queue(core, space, op)
  const shape = shapeOf(kind)
  if (shape) worded(core, space, entry, shape, text, digest, words)
  return id
}
export function mergeableAfter(space: SpaceState, entry: EntryRow, text: string): void {
  const one = space.outbox.find(
    (op) => op.record.t === 'op' && !op.record.sent && op.record.op.t === 'create' && op.record.op.id === entry.id,
  )
  if (one?.record.t !== 'op' || one.record.op.t !== 'create') return
  space.reword(one, { t: 'op', op: { ...one.record.op, mergeable: { text } } })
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
  const entry = space.at(from)
  if (!entry || (inForeignCopy(to) && !inForeignCopy(from))) return
  const parent = folderFor(core, space, folderOf(to))
  carried(space, from, to)
  placing(core, space, entry, parent, keptName(space, entry, from, to))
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
): void {
  placing(core, space, entry, folderFor(core, space, folderOf(to)), name)
  space.changed()
}
export function carried(space: SpaceState, from: string, to: string): void {
  for (const one of atOrUnder(space, from)) {
    space.put(one, { local_path: `${to}${one.local_path.slice(from.length)}` })
  }
  space.changed()
}
function placing(core: Core, space: SpaceState, entry: EntryRow, parent: string | null, name: string): void {
  const seen = space.row.cursor
  const shown = space.shown().entries.get(entry.id)
  if (shown?.parent === parent) {
    if (shown.name !== name) queue(core, space, { op: core.nextId('o'), t: 'rename', id: entry.id, name, seen })
    return
  }
  const op: Kept = { op: core.nextId('o'), t: 'move', id: entry.id, parent, seen }
  if (shown?.name !== name) op.name = name
  queue(core, space, op)
}
export function placed(core: Core, space: SpaceState, places: ReadonlyMap<string, string>): void {
  for (const [id, pos] of places) {
    queue(core, space, { op: core.nextId('o'), t: 'place', id, pos, seen: space.row.cursor })
  }
  if (places.size) space.reorders += 1
}
export function described(core: Core, space: SpaceState, patches: ReadonlyMap<string, MetaPatch>): void {
  for (const [id, meta] of patches) {
    queue(core, space, { op: core.nextId('o'), t: 'meta', id, meta, seen: space.row.cursor })
  }
  if (patches.size) space.reorders += 1
}
export function dropUnmade(core: Core, space: SpaceState, ids: Iterable<string>): void {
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
    core.drop(space, id)
  }
}
export function unsynced(core: Core, space: SpaceState, entry: EntryRow): void {
  space.put(entry, { local_path: '' })
  core.letGo(entry.id)
  if (entry.kind !== 'folder') core.forget(entry.id)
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
export function removed(core: Core, space: SpaceState, path: string, by: 'person' | Absent, back?: string): void {
  const entry = space.at(path)
  if (!entry) return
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
    const unread = wanted.get(one.id)
    if (!unread) continue
    if (space.keepsFew && !core.hasDoc(one.id)) continue
    const pulled = core.numbers.get(one.id)?.pulled
    if (pulled === undefined || unread.docSeq > pulled) seen = Math.min(seen, pulled ?? 0)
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
  space.outbox = space.outbox.filter(({ record }) => record.t !== 'merge' || !going.has(record.merge.mine))
  for (const one of gone) {
    space.put(one, { local_path: '' })
    if (one.kind !== 'folder') core.bin(one.id)
    core.letGo(one.id)
  }
  untied(core, space, pruned)
  deleted(core, space, entry.id, seen, by)
  dropUnmade(core, space, pruned)
  space.changed()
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
function unsent(space: SpaceState, id: string): boolean {
  const one = space.outbox.find(
    (op) => op.record.t === 'op' && !op.record.sent && op.record.op.t === 'delete' && op.record.op.id === id,
  )
  if (one) space.outbox = space.outbox.filter((other) => other !== one)
  return !!one
}
function itself(space: SpaceState, id: string): void {
  for (const one of space.outbox) {
    if (one.record.t !== 'op' || one.record.sent || one.record.op.t !== 'mkdir' || one.record.op.id !== id) continue
    const op = { ...one.record.op }
    delete op.mergeable
    space.reword(one, { t: 'op', op })
  }
}
export async function restored(core: Core, space: SpaceState, key: string, asked: string): Promise<boolean> {
  const went = space.gone.get(key)
  if (!went || !(await space.disk.here())) return false
  const { id, paths: was, hashes } = went
  const top = space.entries.get(id)
  if (!top) return false
  const live = space.shown().entries.get(id)?.deleted === false
  const path = live && !here(top) ? await ownPlace(core, space, id, asked) : asked
  if (heldByAnother(space, path, top)) return false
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
  const queueBack = ({ id }: EntryRow) =>
    queue(core, space, { op: core.nextId('o'), t: 'restore', id, seen: space.row.cursor })
  const full = (at: string) => core.world.join(space.row.root, at)
  const copies: { id: string; at: string; home: string; kind: EntryKind }[] = []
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
        copies.push({ id: entry.id, at: copy, home: entry.local_path, kind: entry.kind as EntryKind })
      }
      queueBack(entry)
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
        await space.changes(entry.id, { t: 'move', from: copy, to: at }, async (disk) => {
          await disk.mkdir(full(folderOf(at)))
          await disk.move(full(copy), full(at), entry.kind === 'folder' ? 'folder' : 'file')
        })
      } catch {
        continue
      }
      if (entry.kind === 'folder') carried.push(at)
      await leftBehind(space, folderOf(copy))
    }
    if (heldByAnother(space, at, entry) || !(await space.disk.exists(full(at)))) {
      if (entry === top) return false
      continue
    }
    if (entry.seq === null && !making(space, entry.id)) {
      const kept = holdsDocument(entry.kind) ? await wordsToKeep(space.disk, full(at)) : {}
      if (kept === null) continue
      const text = kept.text
      await made(core, space, {
        path: at,
        folder: entry.kind === 'folder',
        id: entry.id,
        kind: entry.kind as EntryKind,
        ...(text === undefined ? {} : { text }),
      })
      continue
    }
    const unmade = making(space, entry.id, true)
    const shape = unmade && !core.hasDoc(entry.id) && !core.binned.has(entry.id) ? shapeOf(entry.kind) : null
    const text = shape ? unixLines((await wordsToKeep(space.disk, full(at)))?.text ?? '') : ''
    const digest = await core.world.digest(text)
    space.put(entry, { local_path: at })
    if (entry.kind === 'file') core.touched.add(entry.id)
    const folded = unmade && unsent(space, entry.id)
    if (folded) itself(space, entry.id)
    const deleting = space.outbox.some(({ record }) => record.t === 'op' && record.op.t === 'delete')
    if (!folded || deleting || space.shown().entries.get(entry.id)?.deleted !== false) queueBack(entry)
    if (shape) {
      worded(core, space, entry, shape, text, digest)
      continue
    }
    const kept = await core.unbinned(entry.id)
    if (kept) {
      if (!(await movedOn(core, space, entry, kept, hashes.get(entry.id)))) await foldedOut(core, space, entry)
    } else if (holdsDocument(entry.kind)) {
      const doc = await core.doc(entry.id)
      if (!doc) core.wanted(space.id).set(entry.id, { docSeq: 0, epoch: core.epochs.get(entry.id) ?? 1 })
      const seen = await space.disk.look(full(at))
      if (seen.kind === 'text') await wrote(core, space, entry, seen.text)
      if (doc) await project(core, space, entry, doc)
    }
  }
  for (const copy of copies) {
    if (homeOf(copy.at) !== copy.at) continue
    const seen = await space.disk.look(full(copy.at))
    if (seen.kind === 'gone') continue
    const remove = (disk: RootDisk) => disk.remove(full(copy.at), copy.kind === 'folder' ? copy.kind : seen)
    await space.changes(copy.id, { t: 'remove', from: copy.at }, remove).catch(() => undefined)
    await leftBehind(space, folderOf(copy.at))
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
    queue(core, space, { op: core.nextId('o'), t: 'rename', id, name, seen: space.row.cursor })
  }
  if (space.gone.delete(key)) space.goneChanged()
  untied(
    core,
    space,
    [...was.keys()].filter((one) => !core.binned.get(one)?.pending),
  )
  space.changed()
  return true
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
): Promise<boolean> {
  const seen = await space.disk.look(core.world.join(space.row.root, entry.local_path))
  if (went === undefined || seen.kind !== 'text') return false
  const text = seen.text
  if (went === entry.written_hash && (await core.world.digest(unixLines(text))) !== went) return false
  await wrote(core, space, entry, text)
  await project(core, space, entry, doc)
  return true
}
async function ownPlace(core: Core, space: SpaceState, id: string, asked: string): Promise<string> {
  const want = space.placeOf(id)
  if (want === undefined || space.key(want) === space.key(asked) || space.at(want)) return asked
  const full = (at: string) => core.world.join(space.row.root, at)
  if (await space.disk.exists(full(want))) return asked
  if (folderOf(want) && !(await space.disk.exists(full(folderOf(want))))) return asked
  try {
    const kind = space.entries.get(id)?.kind === 'folder' ? 'folder' : 'file'
    await space.changes(id, { t: 'move', from: asked, to: want }, (disk) => disk.move(full(asked), full(want), kind))
  } catch {
    return asked
  }
  await leftBehind(space, folderOf(asked))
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
export function unstackedNames(core: Core, space: SpaceState): void {
  if (space.row.role === 'read') return
  const tried = unstacking.get(space) ?? new Set<string>()
  unstacking.set(space, tried)
  for (const entry of space.shown().entries.values()) {
    if (entry.deleted || tried.has(entry.id) || !space.entries.has(entry.id) || !naming(space, entry.id)) continue
    const name = unstacked(entry.name)
    if (name === entry.name) continue
    tried.add(entry.id)
    queue(core, space, { op: core.nextId('o'), t: 'rename', id: entry.id, name, seen: space.row.cursor })
  }
}
