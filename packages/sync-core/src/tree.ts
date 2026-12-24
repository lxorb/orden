import { isPdfTarget, pdfOfSidecar } from '@orden/markdown/links'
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
const WORDS = ''
const PUT = '>'
const BACK = '<'
const OPEN = '='
const ALONG = '-'
type What = typeof WORDS | typeof PUT | typeof BACK | typeof OPEN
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
function pdfOf(state: TreeState, { kind, parent, name }: Place & { kind: EntryKind }): TreeEntry | undefined {
  const pdf = kind === 'file' ? pdfOfSidecar(name) : null
  if (pdf === null) return undefined
  const key = nameKey(pdf)
  const live = holding(state, parent, key).find((one) => one.kind === 'file')
  if (live) return live
  let last: TreeEntry | undefined
  for (const one of state.entries.values()) {
    if (!one.deleted || one.kind !== 'file' || one.parent !== parent || nameKey(one.name) !== key) continue
    if (!last || (one.deletedIn ?? 0) > (last.deletedIn ?? 0)) last = one
  }
  return last
}
function above(state: TreeState, entry: TreeEntry): TreeEntry[] {
  const pdf = pdfOf(state, entry)
  return [...(pdf ? [pdf] : []), ...foldersAbove(state, entry.parent)]
}
function unseen(entry: TreeEntry, what: What, seen: number, device: string | undefined): boolean {
  if (what === WORDS && entry.docSeq > seen && (entry.docBy ?? '') !== device) return true
  if (what === BACK && (entry.deletedIn ?? 0) <= seen && unseen(entry, OPEN, seen, device)) return true
  return Object.entries(entry.changesBy ?? {}).some(
    ([by, at]) => at > seen && (/^[<>=-]/.exec(by)?.[0] ?? WORDS) === what && by !== `${what}${device ?? ''}`,
  )
}
function stamp(state: TreeState, entry: TreeEntry, device: string | undefined) {
  entry.seq = tick(state)
  if (device === undefined) delete entry.by
  else entry.by = device
}
function mark(state: TreeState, entry: TreeEntry, what: What, device: string | undefined) {
  stamp(state, entry, device)
  entry.changesBy = { ...entry.changesBy, [`${what}${device ?? ''}`]: entry.seq }
}
type Place = Pick<TreeEntry, 'parent' | 'name' | 'pos'>
function laid(entry: TreeEntry, to: Place) {
  entry.name = to.name
  entry.parent = to.parent
  if (to.pos === undefined) delete entry.pos
  else entry.pos = to.pos
}
function set(state: TreeState, entry: TreeEntry, to: Place, device: string | undefined) {
  const name = freeName(state, to.parent, to.name, entry.kind, entry.id)
  const put = to.parent !== entry.parent
  if (!put && !entry.deleted && name === entry.name && to.pos === entry.pos) return
  laid(entry, { ...to, name })
  entry.deleted = false
  named(state, entry)
  if (put) mark(state, entry, PUT, device)
  else stamp(state, entry, device)
}
function back(state: TreeState, entries: readonly TreeEntry[], what: What, device: string | undefined) {
  for (const one of entries) {
    if (!one.deleted) continue
    set(state, one, one, device)
    mark(state, one, what, device)
  }
}
function revive(state: TreeState, entry: TreeEntry, what: What, device: string | undefined) {
  const along = comesBackWith(state, entry.id)
  back(state, above(state, entry).reverse(), OPEN, device)
  back(state, [entry, ...along], what, device)
}
function wentWith({ deleted, deletedIn, changesBy = {} }: TreeEntry): string | undefined {
  if (!deleted) return undefined
  return Object.keys(changesBy)
    .find((by) => by.startsWith(ALONG) && changesBy[by] === deletedIn)
    ?.slice(ALONG.length)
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
  const batch = entry?.deleted ? entry.deletedIn : undefined
  if (!entry || batch === undefined) return []
  return within(state, entry).filter((one) => one.deleted && one.deletedIn === batch)
}
function within(state: TreeState, entry: TreeEntry): TreeEntry[] {
  if (entry.kind === 'folder') return under(state, entry.id)
  return isPdfTarget(entry.name) ? [...state.entries.values()].filter((one) => pdfOf(state, one) === entry) : []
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
    const pdf = pdfOf(state, { kind, parent, name: wanted })
    const lost = pdf && (pdf.deletedIn ?? 0) > op.seen ? [pdf] : []
    back(state, [...lost, ...foldersAbove(state, parent)].reverse(), OPEN, device)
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
    mark(state, entry, pdf ? WORDS : PUT, device)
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
    const folder = folderNamed(this.state, op.parent, nameKey(heldName(op.name)))
    return folder ? { op: op.op, merged: folder.id } : null
  }
  renamed(op: Op & { t: 'rename' }): OpResult {
    const entry = this.state.entries.get(op.id)
    return entry ? this.put(op, entry, { ...entry, name: op.name }) : { op: op.op, refused: 'gone' }
  }
  put(op: Op, entry: TreeEntry, to: Place): OpResult {
    const { state, device } = this
    const moving = to.parent === entry.parent ? [] : [entry, ...under(state, entry.id)]
    const ids = new Set(moving.map((one) => one.id))
    const along = moving.filter((one) => {
      const folder = wentWith(one)
      return folder !== undefined && !ids.has(folder) && (one.deletedIn ?? 0) > op.seen
    })
    if (!entry.deleted || along.includes(entry)) {
      back(state, foldersAbove(state, to.parent).reverse(), OPEN, device)
      set(state, entry, to, device)
      for (const one of along) if (!state.entries.get(one.parent ?? '')?.deleted) set(state, one, one, device)
      return placement(op, entry)
    }
    if (to.parent !== entry.parent) {
      entry.changesBy = { ...entry.changesBy, [`${PUT}${device ?? ''}`]: state.cursor + 1 }
    }
    laid(entry, { ...to, name: heldName(to.name) })
    stamp(state, entry, entry.by)
    return { op: op.op, refused: 'gone' }
  }
  moved(op: Op & { t: 'move' }): OpResult {
    const { state } = this
    const entry = state.entries.get(op.id)
    if (!entry || !isPlace(state, op.parent)) return { op: op.op, refused: 'gone' }
    if (op.parent === entry.id || foldersAbove(state, op.parent).includes(entry)) {
      return { op: op.op, refused: 'cycle' }
    }
    const pos = op.pos ?? (op.parent === entry.parent ? entry.pos : undefined)
    return this.put(op, entry, {
      parent: op.parent,
      name: op.name ?? entry.name,
      ...(pos === undefined ? {} : { pos }),
    })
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
      stamp(this.state, entry, this.device)
    }
    return placement(op, entry)
  }
  deleted(op: Op & { t: 'delete' }): OpResult {
    const { state, device } = this
    const entry = state.entries.get(op.id)
    if (!entry) return { op: op.op, refused: 'gone' }
    if (entry.deleted) {
      if (wentWith(entry) !== undefined && !unseen(entry, WORDS, op.seen, device)) {
        this.gone(entry, [entry, ...comesBackWith(state, entry.id)])
      }
      return { op: op.op, ok: true }
    }
    const held = within(state, entry).filter((one) => !one.deleted)
    const news = (one: TreeEntry | undefined, what: What) =>
      one?.deleted === false && unseen(one, what, op.seen, device)
    const inside = [entry, ...held.filter((one) => !this.hidden(one.id))]
    const stays = new Set<string>()
    for (const one of inside) {
      const pdf = pdfOf(state, one)
      const all = [one, ...above(state, one)]
      const chain = all.slice(0, all.indexOf(entry) + 1)
      const put = chain.some((at) => at !== entry && !(pdf && at === one) && news(at, PUT))
      const back = chain.some((at) => news(at, BACK))
      if (put || back || news(one, WORDS) || news(pdf, WORDS)) for (const { id } of chain) stays.add(id)
    }
    const goes = inside.filter((one) => !stays.has(one.id))
    const going = new Set(goes.map((one) => one.id))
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
    this.gone(entry, goes)
    return going.has(entry.id) ? { op: op.op, ok: true } : { op: op.op, refused: 'edited' }
  }
  gone(target: TreeEntry, entries: readonly TreeEntry[]) {
    const batch = this.state.cursor + 1
    const along = target.kind === 'folder' ? { [`${ALONG}${target.id}`]: batch } : {}
    for (const one of [...entries].reverse()) {
      one.deleted = true
      one.deletedIn = batch
      if (one !== target) one.changesBy = { ...one.changesBy, ...along }
      stamp(this.state, one, this.device)
    }
  }
  restored(op: Op & { t: 'restore' }): OpResult {
    const { state, device } = this
    const entry = state.entries.get(op.id)
    if (!entry) return { op: op.op, refused: 'gone' }
    if (entry.deleted) revive(state, entry, BACK, device)
    else mark(state, entry, BACK, device)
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
  if (entry.deleted) revive(state, entry, OPEN, undefined)
  mark(state, entry, WORDS, device)
  entry.docSeq = entry.seq
  if (device === undefined) delete entry.docBy
  else entry.docBy = device
  return entry.seq
}
