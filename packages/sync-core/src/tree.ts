import { freeName as freeWhole, freePath } from '@orden/markdown/paths'
import { type ItemMeta, patched, sameMeta } from './meta'
import {
  type CreateOp,
  type EntryKind,
  heldName,
  LONGEST_NAME,
  type MkdirOp,
  type Op,
  type OpResult,
  shortened,
} from './wire'

export interface TreeEntry {
  id: string
  kind: EntryKind
  parent: string | null
  name: string
  deleted: boolean
  seq: number
  docSeq: number
  by?: string
  docBy?: string
  deletedIn?: number
  placedSeq?: number
  placedBy?: string
  changesBy?: Record<string, number>
  pos?: string
  meta?: ItemMeta
}
export interface TreeState {
  readonly entries: Map<string, TreeEntry>
  cursor: number
  readonly done: Map<string, OpResult>
}
export interface OpContext {
  role: 'owner' | 'write' | 'read'
  device?: string
  hashOf?: (id: string) => string | undefined
  hidden?: (id: string) => boolean
}
export function nameKey(name: string): string {
  return name.normalize('NFC').toLowerCase()
}
export function kindOfName(name: string): Exclude<EntryKind, 'folder'> {
  if (/\.(md|markdown|mdown|mkd)$/i.test(name)) return 'note'
  if (/\.canvas$/i.test(name)) return 'canvas'
  if (/\.pages$/i.test(name)) return 'pages'
  if (/\.(url|webloc)$/i.test(name)) return 'url'
  if (/\.term$/i.test(name)) return 'term'
  if (/\.chat$/i.test(name)) return 'chat'
  return 'file'
}
export function treeState(entries: Iterable<TreeEntry> = [], cursor = 0): TreeState {
  const map = new Map<string, TreeEntry>()
  let highest = cursor
  for (const entry of entries) {
    map.set(entry.id, entry)
    highest = Math.max(highest, entry.seq, entry.docSeq)
  }
  return { entries: map, cursor: highest, done: new Map() }
}
function tick(state: TreeState): number {
  state.cursor += 1
  return state.cursor
}
interface Names {
  size: number
  byPlace: Map<string | null, Map<string, Set<TreeEntry>>>
}
const namesOf = new WeakMap<TreeState, Names>()
function placeName(names: Names, entry: TreeEntry) {
  if (entry.deleted) return
  const place = names.byPlace.get(entry.parent) ?? new Map<string, Set<TreeEntry>>()
  names.byPlace.set(entry.parent, place)
  const key = nameKey(entry.name)
  const holders = place.get(key)
  if (holders) holders.add(entry)
  else place.set(key, new Set([entry]))
}
function names(state: TreeState): Names {
  const had = namesOf.get(state)
  if (had?.size === state.entries.size) return had
  const fresh: Names = { size: state.entries.size, byPlace: new Map() }
  for (const entry of state.entries.values()) placeName(fresh, entry)
  namesOf.set(state, fresh)
  return fresh
}
function named(state: TreeState, entry: TreeEntry) {
  const had = namesOf.get(state)
  if (!had) return
  had.size = state.entries.size
  placeName(had, entry)
}
function holdsName(state: TreeState, parent: string | null, key: string, except: string): boolean {
  const holders = names(state).byPlace.get(parent)?.get(key)
  if (!holders) return false
  for (const entry of holders) {
    const there =
      state.entries.get(entry.id) === entry && !entry.deleted && entry.parent === parent && nameKey(entry.name) === key
    if (!there) holders.delete(entry)
    else if (entry.id !== except) return true
  }
  return false
}
function holding(state: TreeState, parent: string | null, key: string): TreeEntry[] {
  return [...(names(state).byPlace.get(parent)?.get(key) ?? [])].filter(
    (entry) =>
      state.entries.get(entry.id) === entry && !entry.deleted && entry.parent === parent && nameKey(entry.name) === key,
  )
}
function folderNamed(state: TreeState, parent: string | null, key: string): TreeEntry | undefined {
  return holding(state, parent, key).find((entry) => entry.kind === 'folder')
}
const aliasesOf = new WeakMap<TreeState, Map<string, string>>()
function aliased(state: TreeState, op: Op): Op {
  const aliases = aliasesOf.get(state)
  if (!aliases) return op
  const to = (id: string) => (state.entries.has(id) ? id : (aliases.get(id) ?? id))
  const into = (parent: string | null) => (parent === null ? null : to(parent))
  if (op.t === 'mkdir' || op.t === 'create') return { ...op, parent: into(op.parent) }
  if (op.t === 'move') return { ...op, id: to(op.id), parent: into(op.parent) }
  return { ...op, id: to(op.id) }
}
export function aliasesIn(state: TreeState): ReadonlyMap<string, string> {
  return aliasesOf.get(state) ?? new Map()
}
function alias(state: TreeState, op: Op, result: OpResult) {
  if (op.t !== 'mkdir' || !('merged' in result)) return
  const aliases = aliasesOf.get(state) ?? new Map<string, string>()
  aliasesOf.set(state, aliases)
  aliases.set(op.id, result.merged)
}
function freeName(state: TreeState, parent: string | null, wanted: string, kind: EntryKind, except: string): string {
  const free = (candidate: string) => !holdsName(state, parent, nameKey(candidate), except)
  const first = (name: string): string =>
    kind === 'folder'
      ? freeWhole(name, (candidate) => !free(candidate))
      : freePath(name, (candidate) => !free(candidate))
  let name = heldName(wanted)
  for (;;) {
    const found = first(name)
    if (found.length <= LONGEST_NAME) return found
    name = shortened(name, found.length - LONGEST_NAME, kind)
  }
}
function holds(state: TreeState, ancestor: string, id: string | null): boolean {
  const seen = new Set<string>()
  for (let at = id; at !== null;) {
    if (at === ancestor) return true
    if (seen.has(at)) return true
    seen.add(at)
    at = state.entries.get(at)?.parent ?? null
  }
  return false
}
function changed(state: TreeState, entry: TreeEntry, device: string | undefined, seen?: number) {
  stamped(state, entry, device, seen)
  if (device !== undefined) entry.changesBy = { ...entry.changesBy, [device]: entry.seq }
}
function taken(state: TreeState, entry: TreeEntry, device: string | undefined) {
  stamped(state, entry, device)
  delete entry.changesBy
}
function stamped(state: TreeState, entry: TreeEntry, device: string | undefined, seen?: number) {
  const place = placing(entry)
  const unseen = seen !== undefined && place.seq > seen && place.by !== undefined && place.by !== device
  entry.seq = tick(state)
  if (unseen) {
    if (place.by !== undefined) entry.by = place.by
    return
  }
  if (device === undefined) delete entry.by
  else entry.by = device
}
function revive(state: TreeState, entry: TreeEntry, device: string | undefined, seen?: number) {
  if (!entry.deleted) return
  entry.name = freeName(state, entry.parent, entry.name, entry.kind, entry.id)
  entry.deleted = false
  delete entry.deletedIn
  named(state, entry)
  changed(state, entry, device, seen)
}
function reviveAbove(state: TreeState, parent: string | null, device: string | undefined, seen?: number) {
  const chain: TreeEntry[] = []
  const passed = new Set<string>()
  for (let at = parent; at !== null && !passed.has(at);) {
    passed.add(at)
    const folder = state.entries.get(at)
    if (!folder) break
    chain.push(folder)
    at = folder.parent
  }
  for (const folder of chain.reverse()) revive(state, folder, device, seen)
}
function isPlace(state: TreeState, parent: string | null): boolean {
  if (parent === null) return true
  return state.entries.get(parent)?.kind === 'folder'
}
function placement(op: Op, entry: TreeEntry): OpResult {
  return { op: op.op, ok: true, id: entry.id, parent: entry.parent, name: entry.name }
}
function under(state: TreeState, folder: string): TreeEntry[] {
  const children = new Map<string, TreeEntry[]>()
  for (const entry of state.entries.values()) {
    if (entry.parent === null) continue
    const list = children.get(entry.parent) ?? []
    list.push(entry)
    children.set(entry.parent, list)
  }
  const out: TreeEntry[] = []
  const seen = new Set<string>([folder])
  const walk = (id: string) => {
    for (const child of children.get(id) ?? []) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      out.push(child)
      if (child.kind === 'folder') walk(child.id)
    }
  }
  walk(folder)
  return out
}
function othersAfter(entry: TreeEntry, seen: number, device: string | undefined): boolean {
  return Object.entries(entry.changesBy ?? {}).some(([by, at]) => by !== device && at > seen)
}
function writtenSince(entry: TreeEntry, seen: number, device: string | undefined): boolean {
  const byOther = (by: string | undefined) => device === undefined || by !== device
  return entry.docSeq > seen && byOther(entry.docBy)
}
function placing(entry: TreeEntry): { seq: number; by: string | undefined } {
  const wordsLast = entry.seq === entry.docSeq && entry.placedSeq !== undefined
  return wordsLast ? { seq: entry.placedSeq ?? entry.seq, by: entry.placedBy } : { seq: entry.seq, by: entry.by }
}
function changedSince(entry: TreeEntry, seen: number, device: string | undefined): boolean {
  const place = placing(entry)
  const byOther = device === undefined || place.by !== device
  return (place.seq > seen && byOther) || writtenSince(entry, seen, device) || othersAfter(entry, seen, device)
}
function othersSince(entry: TreeEntry, seen: number, device: string | undefined): boolean {
  const place = placing(entry)
  const ownSince = device !== undefined && (entry.changesBy?.[device] ?? -1) >= place.seq
  const byOther = place.by !== undefined && !ownSince && (device === undefined || place.by !== device)
  return (place.seq > seen && byOther) || writtenSince(entry, seen, device) || othersAfter(entry, seen, device)
}
class Rules {
  constructor(
    private readonly state: TreeState,
    private readonly device: string | undefined,
    private readonly hashOf?: (id: string) => string | undefined,
    private readonly hidden: (id: string) => boolean = () => false,
  ) {}
  made(op: Op, id: string, kind: EntryKind, parent: string | null, wanted: string, pos?: string): OpResult {
    const { state, device } = this
    const existing = state.entries.get(id)
    if (existing) return existing.deleted ? { op: op.op, refused: 'gone' } : placement(op, existing)
    if (!isPlace(state, parent)) return { op: op.op, refused: 'gone' }
    reviveAbove(state, parent, device, op.seen)
    const entry: TreeEntry = {
      id,
      kind,
      parent,
      name: freeName(state, parent, wanted, kind, id),
      deleted: false,
      seq: 0,
      docSeq: 0,
    }
    if (pos !== undefined) entry.pos = pos
    changed(state, entry, device)
    state.entries.set(id, entry)
    named(state, entry)
    return placement(op, entry)
  }
  twin(op: CreateOp): OpResult | null {
    const { state, hashOf } = this
    if (!op.hash || !hashOf || state.entries.has(op.id)) return null
    const wanted = op.hash.toLowerCase()
    let found: string | undefined
    freePath(heldName(op.name), (candidate) => {
      const holders = holding(state, op.parent, nameKey(candidate))
      found ??= holders.find(
        (one) => one.kind === op.kind && !this.hidden(one.id) && hashOf(one.id)?.toLowerCase() === wanted,
      )?.id
      return holders.length > 0 && found === undefined
    })
    return found === undefined ? null : { op: op.op, merged: found }
  }
  merged(op: CreateOp): OpResult | null {
    if (!op.mergeable) return this.twin(op)
    const key = nameKey(op.name)
    for (const one of this.state.entries.values()) {
      if (one.deleted || one.parent !== op.parent || one.kind !== op.kind || this.hidden(one.id)) continue
      if (one.id !== op.id && nameKey(one.name) === key) return { op: op.op, merged: one.id }
    }
    return null
  }
  joined(op: MkdirOp): OpResult | null {
    if (!op.mergeable || this.state.entries.has(op.id)) return null
    const folder = folderNamed(this.state, op.parent, nameKey(heldName(op.name)))
    return folder ? { op: op.op, merged: folder.id } : null
  }
  target(op: Op & { id: string }): TreeEntry | OpResult {
    const entry = this.state.entries.get(op.id)
    if (!entry) return { op: op.op, refused: 'gone' }
    if (!entry.deleted) return entry
    if (entry.seq <= op.seen) return { op: op.op, refused: 'gone' }
    reviveAbove(this.state, entry.parent, this.device, op.seen)
    revive(this.state, entry, this.device, op.seen)
    return entry
  }
  renamed(op: Op & { t: 'rename' }): OpResult {
    const entry = this.target(op)
    if (!isEntry(entry)) return entry
    const name = freeName(this.state, entry.parent, op.name, entry.kind, entry.id)
    if (name !== entry.name) {
      entry.name = name
      named(this.state, entry)
      changed(this.state, entry, this.device, op.seen)
    }
    return placement(op, entry)
  }
  moved(op: Op & { t: 'move' }): OpResult {
    const { state, device } = this
    const current = state.entries.get(op.id)
    if (!current || !isPlace(state, op.parent)) return { op: op.op, refused: 'gone' }
    if (current.kind === 'folder' && holds(state, current.id, op.parent)) {
      return { op: op.op, refused: 'cycle' }
    }
    const entry = this.target(op)
    if (!isEntry(entry)) return entry
    reviveAbove(state, op.parent, device, op.seen)
    const name = freeName(state, op.parent, op.name ?? entry.name, entry.kind, entry.id)
    const pos = op.pos ?? (op.parent === entry.parent ? entry.pos : undefined)
    if (name !== entry.name || op.parent !== entry.parent || pos !== entry.pos) {
      entry.name = name
      entry.parent = op.parent
      named(state, entry)
      if (pos === undefined) delete entry.pos
      else entry.pos = pos
      changed(state, entry, device, op.seen)
    }
    return placement(op, entry)
  }
  placed(op: Op & { t: 'place' }): OpResult {
    const entry = this.state.entries.get(op.id)
    if (!entry || entry.deleted) return { op: op.op, refused: 'gone' }
    if (entry.pos !== op.pos) {
      entry.pos = op.pos
      changed(this.state, entry, this.device, op.seen)
    }
    return placement(op, entry)
  }
  described(op: Op & { t: 'meta' }): OpResult {
    const entry = this.state.entries.get(op.id)
    if (!entry || entry.deleted) return { op: op.op, refused: 'gone' }
    const meta = patched(entry.meta, op.meta)
    if (!sameMeta(meta, entry.meta)) {
      if (meta === undefined) delete entry.meta
      else entry.meta = meta
      changed(this.state, entry, this.device, op.seen)
    }
    return placement(op, entry)
  }
  deleted(op: Op & { t: 'delete' }): OpResult {
    const { state, device } = this
    const entry = state.entries.get(op.id)
    if (!entry) return { op: op.op, refused: 'gone' }
    if (entry.deleted) return { op: op.op, ok: true }
    if (entry.kind !== 'folder') {
      if (othersSince(entry, op.seen, device)) return { op: op.op, refused: 'edited' }
      entry.deleted = true
      taken(state, entry, device)
      entry.deletedIn = entry.seq
      return { op: op.op, ok: true }
    }
    if (othersSince(entry, op.seen, device)) return { op: op.op, refused: 'edited' }
    const held = under(state, entry.id).filter((one) => !one.deleted)
    const inside = held.filter((one) => !this.hidden(one.id))
    const changed = new Set(inside.filter((one) => changedSince(one, op.seen, device)).map((one) => one.id))
    const cameWith = (one: TreeEntry): boolean => {
      for (let at: string | null = one.id; at !== null && at !== entry.id;) {
        if (changed.has(at)) return true
        at = state.entries.get(at)?.parent ?? null
      }
      return false
    }
    const kept = new Set<string>()
    for (const one of inside) {
      if (!cameWith(one)) continue
      for (let at: string | null = one.id; at !== null && !kept.has(at);) {
        kept.add(at)
        at = state.entries.get(at)?.parent ?? null
      }
    }
    const going = new Set([entry, ...inside].flatMap((one) => (kept.has(one.id) ? [] : [one.id])))
    for (const one of held) {
      if (!this.hidden(one.id) || one.parent === null || !going.has(one.parent)) continue
      let parent: string | null = one.parent
      while (parent !== null && going.has(parent)) parent = state.entries.get(parent)?.parent ?? null
      one.name = freeName(state, parent, one.name, one.kind, one.id)
      one.parent = parent
      delete one.pos
      named(state, one)
      stamped(state, one, undefined)
    }
    const batch = state.cursor + 1
    for (const one of inside.reverse()) {
      if (kept.has(one.id)) continue
      one.deleted = true
      one.deletedIn = batch
      taken(state, one, device)
    }
    if (kept.has(entry.id)) return { op: op.op, refused: 'edited' }
    entry.deleted = true
    entry.deletedIn = batch
    taken(state, entry, device)
    return { op: op.op, ok: true }
  }
  restored(op: Op & { t: 'restore' }): OpResult {
    const { state, device } = this
    const entry = state.entries.get(op.id)
    if (!entry) return { op: op.op, refused: 'gone' }
    if (!entry.deleted) {
      changed(state, entry, device)
      return placement(op, entry)
    }
    const batch = entry.deletedIn
    reviveAbove(state, entry.parent, device, op.seen)
    revive(state, entry, device, op.seen)
    if (entry.kind === 'folder' && batch !== undefined) {
      for (const one of under(state, entry.id)) {
        if (one.deleted && one.deletedIn === batch) revive(state, one, device)
      }
    }
    return placement(op, entry)
  }
  applied(op: Op): OpResult {
    if (this.hidden(op.id)) {
      return op.t === 'delete' ? { op: op.op, ok: true } : { op: op.op, refused: 'gone' }
    }
    switch (op.t) {
      case 'mkdir':
        return this.joined(op) ?? this.made(op, op.id, 'folder', op.parent, op.name, op.pos)
      case 'create':
        return this.merged(op) ?? this.made(op, op.id, op.kind, op.parent, op.name, op.pos)
      case 'rename':
        return this.renamed(op)
      case 'move':
        return this.moved(op)
      case 'delete':
        return this.deleted(op)
      case 'restore':
        return this.restored(op)
      case 'place':
        return this.placed(op)
      case 'meta':
        return this.described(op)
    }
  }
}
function isEntry(value: TreeEntry | OpResult): value is TreeEntry {
  return 'kind' in value
}
export function applyOp(state: TreeState, op: Op, context: OpContext): OpResult {
  const before = state.done.get(op.op)
  if (before) {
    alias(state, op, before)
    return before
  }
  const result: OpResult =
    context.role === 'read'
      ? { op: op.op, refused: 'role' }
      : new Rules(state, context.device, context.hashOf, context.hidden).applied(aliased(state, op))
  state.done.set(op.op, result)
  alias(state, op, result)
  return result
}
export function contentChanged(state: TreeState, id: string, device?: string): number {
  const entry = state.entries.get(id)
  if (!entry) return state.cursor
  const revived = entry.deleted
  if (revived) {
    reviveAbove(state, entry.parent, device)
    revive(state, entry, device)
  }
  if (entry.seq !== entry.docSeq || entry.placedSeq === undefined) {
    entry.placedSeq = entry.seq
    if (entry.by === undefined || revived) delete entry.placedBy
    else entry.placedBy = entry.by
  }
  changed(state, entry, device)
  entry.docSeq = entry.seq
  if (device === undefined) delete entry.docBy
  else entry.docBy = device
  return entry.seq
}
