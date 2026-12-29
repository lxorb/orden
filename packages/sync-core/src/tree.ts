import { freeName as freeWhole, freePath } from '@orden/markdown/paths'
import { type ItemMeta, patched, sameMeta } from './meta'
import { LONGEST_NAME } from './name'
import { type CreateOp, type EntryKind, heldName, type MkdirOp, type Op, type OpResult, shortened } from './wire'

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
const NOBODY = ''
const BY_WORDS = '*'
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
export function folderBeside(
  state: TreeState,
  { parent, name }: Pick<MkdirOp, 'parent' | 'name'>,
): TreeEntry | undefined {
  return holding(state, parent, nameKey(heldName(name))).find((entry) => entry.kind === 'folder')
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
function foldersAbove(state: TreeState, parent: string | null): TreeEntry[] {
  const out: TreeEntry[] = []
  for (let at = parent; at !== null;) {
    const folder = state.entries.get(at)
    if (!folder || out.includes(folder)) break
    out.push(folder)
    at = folder.parent
  }
  return out
}
function changesOf(entry: TreeEntry): Record<string, number> {
  const out = { ...entry.changesBy }
  const add = (by: string, at: number) => (out[by] = Math.max(out[by] ?? 0, at))
  if (entry.docSeq > 0) add(entry.docBy ?? NOBODY, entry.docSeq)
  if (entry.placedBy !== undefined && entry.placedSeq !== undefined) add(entry.placedBy, entry.placedSeq)
  if (!entry.changesBy && entry.by !== undefined && entry.seq !== entry.deletedIn) add(entry.by, entry.seq)
  return out
}
function changedSince(entry: TreeEntry, seen: number, device: string | undefined, settled = 0): boolean {
  const knew = (by: string) => (by === BY_WORDS ? (entry.deletedIn ?? 0) > seen : by === device)
  return Object.entries(changesOf(entry)).some(([by, at]) => at > Math.max(seen, settled) && !knew(by))
}
function stamp(state: TreeState, entry: TreeEntry, device: string | undefined) {
  entry.changesBy = changesOf(entry)
  entry.seq = tick(state)
  if (device === undefined || device === BY_WORDS) delete entry.by
  else entry.by = device
}
function changed(state: TreeState, entry: TreeEntry, device: string | undefined) {
  stamp(state, entry, device)
  entry.changesBy = { ...entry.changesBy, [device ?? NOBODY]: entry.seq }
}
function set(
  state: TreeState,
  entry: TreeEntry,
  to: Pick<TreeEntry, 'parent' | 'name' | 'pos'>,
  device: string | undefined,
) {
  const name = freeName(state, to.parent, to.name, entry.kind, entry.id)
  if (!entry.deleted && name === entry.name && to.parent === entry.parent && to.pos === entry.pos) return
  const mark = entry.deleted || to.parent !== entry.parent ? changed : stamp
  entry.name = name
  entry.parent = to.parent
  if (to.pos === undefined) delete entry.pos
  else entry.pos = to.pos
  entry.deleted = false
  named(state, entry)
  mark(state, entry, device)
}
function openUp(state: TreeState, parent: string | null, device: string | undefined) {
  for (const folder of foldersAbove(state, parent).reverse()) if (folder.deleted) set(state, folder, folder, device)
}
function put(
  state: TreeState,
  entry: TreeEntry,
  to: Pick<TreeEntry, 'parent' | 'name' | 'pos'>,
  device: string | undefined,
  along: readonly TreeEntry[] = comesBackWith(state, entry.id),
) {
  openUp(state, to.parent, device)
  set(state, entry, to, device)
  for (const one of along) set(state, one, one, device)
}
function isPlace(state: TreeState, parent: string | null): boolean {
  if (parent === null) return true
  return state.entries.get(parent)?.kind === 'folder'
}
function placement(op: Op, entry: TreeEntry): OpResult {
  return { op: op.op, ok: true, id: entry.id, parent: entry.parent, name: entry.name }
}
export function comesBackWith(state: TreeState, id: string): TreeEntry[] {
  const entry = state.entries.get(id)
  return entry?.deleted ? wentWith(state, entry) : []
}
function wentWith(state: TreeState, { id, kind, deletedIn }: TreeEntry): TreeEntry[] {
  if (kind !== 'folder' || deletedIn === undefined) return []
  const stays = new Set<string | null>()
  return under(state, id).filter((one) => {
    if (one.deleted && (one.deletedIn !== deletedIn || stays.has(one.parent))) stays.add(one.id)
    return one.deleted && !stays.has(one.id)
  })
}
function under(state: TreeState, folder: string): TreeEntry[] {
  if (state.entries.get(folder)?.kind !== 'folder') return []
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
    openUp(state, parent, device)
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
    const one = holding(this.state, op.parent, nameKey(op.name)).find(
      ({ id, kind }) => id !== op.id && kind === op.kind && !this.hidden(id),
    )
    return one ? { op: op.op, merged: one.id } : null
  }
  joined(op: MkdirOp): OpResult | null {
    if (!op.mergeable || this.state.entries.has(op.id)) return null
    const folder = folderBeside(this.state, op)
    return folder ? { op: op.op, merged: folder.id } : null
  }
  renamed(op: Op & { t: 'rename' }): OpResult {
    const entry = this.state.entries.get(op.id)
    if (!entry || entry.deleted) return { op: op.op, refused: 'gone' }
    put(this.state, entry, { ...entry, name: op.name }, this.device)
    return placement(op, entry)
  }
  moved(op: Op & { t: 'move' }): OpResult {
    const { state, device } = this
    const entry = state.entries.get(op.id)
    if (!entry || !isPlace(state, op.parent)) return { op: op.op, refused: 'gone' }
    if (entry.deleted && (op.parent === entry.parent || entry.seq <= op.seen)) return { op: op.op, refused: 'gone' }
    if (op.parent === entry.id || foldersAbove(state, op.parent).includes(entry)) {
      return { op: op.op, refused: 'cycle' }
    }
    const pos = op.pos ?? (op.parent === entry.parent ? entry.pos : undefined)
    const unheard = entry.deleted || (op.parent !== entry.parent && (entry.deletedIn ?? 0) > op.seen)
    const to = { parent: op.parent, name: op.name ?? entry.name, ...(pos === undefined ? {} : { pos }) }
    put(state, entry, to, device, unheard ? wentWith(state, entry) : [])
    return placement(op, entry)
  }
  placed(op: Op & { t: 'place' }): OpResult {
    const entry = this.state.entries.get(op.id)
    if (!entry || entry.deleted) return { op: op.op, refused: 'gone' }
    if (entry.pos !== op.pos) {
      entry.pos = op.pos
      stamp(this.state, entry, this.device)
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
      changed(this.state, entry, this.device)
    }
    return placement(op, entry)
  }
  deleted(op: Op & { t: 'delete' }): OpResult {
    const { state, device } = this
    const entry = state.entries.get(op.id)
    if (!entry) return { op: op.op, refused: 'gone' }
    if (entry.deleted) {
      const folder = entry.parent === null ? undefined : state.entries.get(entry.parent)
      if (folder?.deleted && folder.deletedIn === entry.deletedIn) this.gone([entry, ...comesBackWith(state, entry.id)])
      return { op: op.op, ok: true }
    }
    const held = under(state, entry.id).filter((one) => !one.deleted)
    const inside = held.filter((one) => !this.hidden(one.id))
    const others = inside.some((one) => changedSince(one, op.seen, device))
    if (others || changedSince(entry, op.seen, device, entry.deletedIn)) {
      return { op: op.op, refused: 'edited' }
    }
    const going = new Set([entry.id, ...inside.map((one) => one.id)])
    for (const one of held) {
      if (!this.hidden(one.id) || one.parent === null || !going.has(one.parent)) continue
      let parent: string | null = one.parent
      while (parent !== null && going.has(parent)) parent = state.entries.get(parent)?.parent ?? null
      one.name = freeName(state, parent, one.name, one.kind, one.id)
      one.parent = parent
      delete one.pos
      named(state, one)
      stamp(state, one, undefined)
    }
    this.gone([entry, ...inside])
    return { op: op.op, ok: true }
  }
  gone(entries: readonly TreeEntry[]) {
    const batch = this.state.cursor + 1
    for (const one of [...entries].reverse()) {
      one.deleted = true
      one.deletedIn = batch
      stamp(this.state, one, this.device)
    }
  }
  restored(op: Op & { t: 'restore' }): OpResult {
    const { state, device } = this
    const entry = state.entries.get(op.id)
    if (!entry) return { op: op.op, refused: 'gone' }
    if (entry.deleted) put(state, entry, entry, device)
    else changed(state, entry, device)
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
  if (entry.deleted) put(state, entry, entry, BY_WORDS)
  changed(state, entry, device)
  entry.docSeq = entry.seq
  if (device === undefined) delete entry.docBy
  else entry.docBy = device
  return entry.seq
}
