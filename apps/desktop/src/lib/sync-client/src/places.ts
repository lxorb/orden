import type { Read } from '@orden/contracts'
import { freePath } from '@orden/markdown/paths'
import {
  inForeignCopy,
  isOwnFile,
  hash32,
  patched,
  sameMeta,
  byPosition,
  applyOp,
  nameKey,
  treeState,
  type OpResult,
  type Op,
  type ItemMeta,
  type MetaPatch,
  type TreeEntry,
  type TreeState,
} from '@orden/sync-core'
import { isReserved, keptShaped, type RootId } from '../../platform/src/api'
import { holdsDocument } from './kinds'

const hiddenName = (name: string) => name.startsWith('.') && !isOwnFile(name)
export const hiddenPath = (path: string) => path.split(/[\\/]/).some(hiddenName)
import { emptyKeeping } from './keeping'
import { emptyOrdering, type Gone, type Keeping, type Ordering, type Outgoing } from './records'
import type { EntryRow, OutboxRow, SpaceRow } from './store'
import { type Bare, RootDisk } from './root-disk'
import { type Disk, UNREAD, type World } from './world'
export interface Outboxed {
  row: OutboxRow
  record: Outgoing
}
export class Unsent {
  private readonly marks = new Map<string, object>()
  has(id: string): boolean {
    return this.marks.has(id)
  }
  mark(id: string): object | undefined {
    return this.marks.get(id)
  }
  [Symbol.iterator](): Iterator<string> {
    return this.marks.keys()
  }
  add(id: string): void {
    this.marks.set(id, {})
  }
  settled(id: string, mark: object | undefined): void {
    if (this.marks.get(id) === mark) this.marks.delete(id)
  }
}
export const SEP = '/'
export function folderOf(path: string): string {
  const at = path.lastIndexOf(SEP)
  return at < 0 ? '' : path.slice(0, at)
}
export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf(SEP) + 1)
}
export function joined(folder: string, name: string): string {
  return folder ? `${folder}${SEP}${name}` : name
}
const FORBIDDEN = '<>:"\\|?*'
function localName(name: string, platform: World['platform']): string {
  if (platform === 'windows') {
    let out = Array.from(name, (char) => (char < ' ' || FORBIDDEN.includes(char) ? '_' : char)).join('')
    if (isReserved(out)) out = `_${out}`
    return out.replace(/[. ]+$/, (tail) => '_'.repeat(tail.length))
  }
  if (platform === 'mac') return name.replace(/:/g, '_')
  return name
}
export function windowsPath(root: string): boolean {
  return /^[a-zA-Z]:/.test(root) || root.includes('\\')
}
type Placed = (row: EntryRow, from: string, to: string) => void
function added(map: Map<string, Set<string>>, key: string, id: string) {
  const ids = map.get(key)
  if (ids) ids.add(id)
  else map.set(key, new Set([id]))
}
function taken(map: Map<string, Set<string>>, key: string, id: string) {
  const ids = map.get(key)
  ids?.delete(id)
  if (ids?.size === 0) map.delete(key)
}
const watched = new WeakMap<EntryRow, { path: string; maps: Set<Entries> }>()
function watch(row: EntryRow, map: Entries) {
  const had = watched.get(row)
  if (had) {
    had.maps.add(map)
    return
  }
  const slot = { path: row.local_path, maps: new Set([map]) }
  watched.set(row, slot)
  Object.defineProperty(row, 'local_path', {
    configurable: true,
    enumerable: true,
    get: () => slot.path,
    set: (to: string) => {
      const from = slot.path
      slot.path = to
      if (from !== to) for (const one of slot.maps) one.moved(row, from, to)
    },
  })
}
class Entries extends Map<string, EntryRow> {
  constructor(
    private readonly placed: Placed,
    rows: readonly EntryRow[],
  ) {
    super()
    for (const row of rows) this.set(row.id, row)
  }
  moved(row: EntryRow, from: string, to: string) {
    if (super.get(row.id) === row) this.placed(row, from, to)
  }
  override set(id: string, row: EntryRow): this {
    const had = super.get(id)
    if (had === row) return this
    if (had) this.letGo(had)
    super.set(id, row)
    watch(row, this)
    this.placed(row, '', row.local_path)
    return this
  }
  override delete(id: string): boolean {
    const had = super.get(id)
    if (had) this.letGo(had)
    return super.delete(id)
  }
  override clear() {
    for (const row of super.values()) this.letGo(row)
    super.clear()
  }
  private letGo(row: EntryRow) {
    this.placed(row, row.local_path, '')
    watched.get(row)?.maps.delete(this)
  }
}
export class SpaceState {
  readonly disk: RootDisk
  readonly entries: Map<string, EntryRow>
  outbox: Outboxed[]
  ordering: Ordering
  gone: Gone = new Map()
  keeping: Keeping = emptyKeeping()
  lostCheckedAt = -Infinity
  readonly emptied = new Set<string>()
  readonly unsure = new Set<string>()
  readonly rootId: RootId | null = null
  readonly left: RootId | undefined
  readonly settling = new Map<string, Promise<unknown>>()
  private shownCache: TreeState | null = null
  private pathsCache: Map<string, string> | null = null
  private placedCache: Map<string, { folder: string; names: string[] }> | null = null
  private readonly holding = new Map<string, Set<string>>()
  private readonly within = new Map<string, Set<string>>()
  private readonly keys = new Map<string, string>()
  private shownAt: { paths: Map<string, string>; keys: Map<string, string[]> } | null = null
  private namesAt: Map<string | null, { taken: Set<string>; own: Set<string> }> | null = null
  private loose: Set<string> | null = null
  constructor(
    public row: SpaceRow,
    entries: readonly EntryRow[],
    outbox: readonly Outboxed[],
    private readonly device: string,
    private readonly world: Pick<World, 'platform' | 'foldsCase' | 'lazy'> & Bare,
    ordering: Ordering = emptyOrdering(),
    private readonly lastByMe: (id: string) => boolean = () => false,
  ) {
    this.disk = new RootDisk(world, this)
    this.entries = new Entries((row, from, to) => {
      this.unhold(row.id, from)
      this.hold(row.id, to)
      this.loose?.add(row.id)
    }, entries)
    this.outbox = [...outbox]
    this.ordering = ordering
  }
  get id(): string {
    return this.row.space_id
  }
  changed() {
    this.shownCache = null
    this.pathsCache = null
    this.placedCache = null
    this.namesAt = null
    this.loose = null
  }
  looseIds(): ReadonlySet<string> | null {
    return this.loose
  }
  settledBut(wanted: Map<string, string>, unsettled: readonly EntryRow[]) {
    if (this.pathsCache === wanted) this.loose = new Set(unsettled.map((entry) => entry.id))
  }
  confirmed(): TreeState {
    const entries: TreeEntry[] = []
    for (const entry of this.entries.values()) {
      if (entry.seq === null) continue
      entries.push({
        id: entry.id,
        kind: entry.kind as TreeEntry['kind'],
        parent: entry.parent,
        name: entry.name,
        deleted: entry.deleted,
        seq: entry.seq,
        docSeq: 0,
        ...(this.lastByMe(entry.id) ? { by: this.device } : {}),
        ...this.positionOf(entry.id),
        ...this.metaOf(entry.id),
      })
    }
    return treeState(entries, this.row.cursor)
  }
  private positionOf(id: string): { pos?: string } {
    const pos = this.ordering.positions.get(id)
    return pos === undefined ? {} : { pos }
  }
  private metaOf(id: string): { meta?: ItemMeta } {
    const meta = this.ordering.meta.get(id)
    return meta === undefined ? {} : { meta }
  }
  described(): Map<string, ItemMeta> {
    const paths = this.paths()
    const out = new Map<string, ItemMeta>()
    for (const entry of this.shown().entries.values()) {
      const path = paths.get(entry.id)
      if (entry.deleted || entry.meta === undefined || path === undefined) continue
      out.set(path, entry.meta)
    }
    return out
  }
  shown(): TreeState {
    if (this.shownCache) return this.shownCache
    const state = this.confirmed()
    for (const one of this.outbox) this.showing(state, one)
    this.shownCache = state
    return state
  }
  private showing(state: TreeState, one: Outboxed) {
    if (one.record.t !== 'op') return
    const op: Op = { ...one.record.op }
    if (op.t === 'create' || op.t === 'mkdir') delete op.mergeable
    applyOp(state, op, { role: 'owner', device: this.device })
  }
  paths(): Map<string, string> {
    if (this.pathsCache) return this.pathsCache
    const shown = this.shown()
    const children = new Map<string | null, TreeEntry[]>()
    for (const entry of shown.entries.values()) {
      if (entry.deleted) continue
      const list = children.get(entry.parent) ?? []
      list.push(entry)
      children.set(entry.parent, list)
    }
    const out = new Map<string, string>()
    const names = new Map<string | null, { taken: Set<string>; own: Set<string> }>()
    const walk = (parent: string | null, folder: string) => {
      const siblings = (children.get(parent) ?? []).sort((a, b) => (a.id < b.id ? -1 : 1))
      const taken = new Set<string>()
      const own = new Set(siblings.map((entry) => this.key(this.spelled(entry.name))))
      names.set(parent, { taken, own })
      for (const entry of siblings) {
        const wanted = this.spelled(entry.name)
        if (hiddenName(wanted)) continue
        const name = freePath(wanted, (one) => taken.has(this.key(one)) || (one !== wanted && own.has(this.key(one))))
        taken.add(this.key(name))
        const path = joined(folder, name)
        out.set(entry.id, path)
        if (entry.kind === 'folder') walk(entry.id, path)
      }
    }
    walk(null, '')
    this.pathsCache = out
    this.namesAt = names
    return out
  }
  placeOf(id: string): string | undefined {
    const path = this.paths().get(id)
    const parent = this.shown().entries.get(id)?.parent
    if (path === undefined || parent === undefined) return undefined
    if (parent === null) return path
    const folder = this.entries.get(parent)?.local_path
    return folder ? joined(folder, nameOf(path)) : undefined
  }
  private pathed(paths: Map<string, string>, shown: TreeState, id: string): boolean {
    const names = this.namesAt
    const entry = shown.entries.get(id)
    if (!names || !entry || entry.deleted || paths.has(id)) return false
    const folder = entry.parent === null ? '' : paths.get(entry.parent)
    const place = names.get(entry.parent)
    if (folder === undefined || (!place && entry.parent !== null)) return false
    const name = this.spelled(entry.name)
    if (hiddenName(name)) return false
    const key = this.key(name)
    if (place && (place.taken.has(key) || place.own.has(key))) return false
    const siblings = place ?? { taken: new Set<string>(), own: new Set<string>() }
    names.set(entry.parent, siblings)
    siblings.taken.add(key)
    siblings.own.add(key)
    if (entry.kind === 'folder') names.set(id, { taken: new Set(), own: new Set() })
    const path = joined(folder, name)
    paths.set(id, path)
    if (this.shownAt?.paths === paths) {
      const at = this.keyOf(path)
      const ids = this.shownAt.keys.get(at)
      if (ids) ids.push(id)
      else this.shownAt.keys.set(at, [id])
    }
    return true
  }
  placedNames(): Map<string, { folder: string; names: string[] }> {
    if (this.placedCache) return this.placedCache
    const shown = this.shown()
    const paths = this.paths()
    const groups = new Map<string, { folder: string; rows: TreeEntry[] }>()
    for (const entry of shown.entries.values()) {
      if (entry.deleted || entry.pos === undefined || !paths.has(entry.id)) continue
      const folder = entry.parent === null ? '' : paths.get(entry.parent)
      if (folder === undefined) continue
      const group = groups.get(this.key(folder)) ?? { folder, rows: [] }
      group.rows.push(entry)
      groups.set(this.key(folder), group)
    }
    const out = new Map<string, { folder: string; names: string[] }>()
    for (const [key, { folder, rows }] of groups) {
      const names = rows.sort(byPosition).map((entry) => nameOf(paths.get(entry.id) ?? ''))
      out.set(key, { folder, names })
    }
    this.placedCache = out
    return out
  }
  childrenAt(folder: string): Map<string, TreeEntry> | null {
    const parent = this.folderAt(folder)
    if (parent === undefined) return null
    const paths = this.paths()
    const out = new Map<string, TreeEntry>()
    for (const entry of this.shown().entries.values()) {
      const path = paths.get(entry.id)
      if (entry.deleted || entry.parent !== parent || path === undefined) continue
      out.set(nameOf(path), entry)
    }
    return out
  }
  spelled(name: string): string {
    return keptShaped(this.row.root) ? name : localName(name, this.world.platform)
  }
  key(path: string): string {
    return this.world.foldsCase ? nameKey(path) : path.normalize('NFC')
  }
  get keepsFew(): boolean {
    return this.world.lazy === true && this.keeping.on && !this.keeping.refused
  }
  at(path: string): EntryRow | null {
    const wanted = this.key(path)
    const held = this.holding.get(wanted)
    if (held?.size === 1) {
      const [id] = held
      const entry = id === undefined ? undefined : this.entries.get(id)
      if (entry) return entry
    } else if (held) {
      for (const entry of this.entries.values()) {
        if (entry.local_path && this.key(entry.local_path) === wanted) return entry
      }
    }
    if (!this.keepsFew) return null
    for (const id of this.shownKeys().get(wanted) ?? []) {
      const entry = this.entries.get(id)
      if (entry && !entry.local_path && entry.seq !== null && holdsDocument(entry.kind)) return entry
    }
    return null
  }
  awaitedAt(path: string): EntryRow | null {
    for (const id of this.shownKeys().get(this.key(path)) ?? []) {
      const entry = this.entries.get(id)
      if (entry?.kind === 'file' && !entry.local_path && entry.seq !== null && this.isLive(id)) return entry
    }
    return null
  }
  private keyOf(path: string): string {
    let key = this.keys.get(path)
    if (key === undefined) {
      if (this.keys.size > (this.holding.size + this.within.size) * 4 + 64) this.keys.clear()
      key = this.key(path)
      this.keys.set(path, key)
    }
    return key
  }
  heldAt(path: string): EntryRow[] {
    const out: EntryRow[] = []
    for (const id of this.holding.get(this.key(path)) ?? []) {
      const entry = this.entries.get(id)
      if (entry) out.push(entry)
    }
    return out
  }
  wantedAt(path: string): readonly string[] {
    return this.shownKeys().get(this.key(path)) ?? []
  }
  inside(folder: string): EntryRow[] {
    const out: EntryRow[] = []
    for (const id of this.within.get(this.key(folder)) ?? []) {
      const entry = this.entries.get(id)
      if (entry?.local_path) out.push(entry)
    }
    return out
  }
  drives(path: string, below: boolean): EntryRow[] {
    const near = below ? this.inside(path) : []
    for (let at = path; at; at = folderOf(at)) near.push(...this.heldAt(at))
    return near.filter((one) => one.kind === 'folder' && one.written_hash)
  }
  private hold(id: string, path: string) {
    if (!path) return
    added(this.holding, this.keyOf(path), id)
    for (let at = folderOf(path); at; at = folderOf(at)) added(this.within, this.keyOf(at), id)
  }
  private unhold(id: string, path: string) {
    if (!path) return
    taken(this.holding, this.keyOf(path), id)
    for (let at = folderOf(path); at; at = folderOf(at)) taken(this.within, this.keyOf(at), id)
  }
  private shownKeys(): Map<string, string[]> {
    const paths = this.paths()
    if (this.shownAt?.paths === paths) return this.shownAt.keys
    const keys = new Map<string, string[]>()
    for (const [id, shown] of paths) {
      const key = this.keyOf(shown)
      const ids = keys.get(key)
      if (ids) ids.push(id)
      else keys.set(key, [id])
    }
    this.shownAt = { paths, keys }
    return keys
  }
  folderAt(path: string): string | null | undefined {
    if (!path) return null
    const entry = this.at(path)
    if (entry) return entry.kind === 'folder' && (!entry.deleted || this.isLive(entry.id)) ? entry.id : undefined
    for (const id of this.shownKeys().get(this.key(path)) ?? []) {
      const one = this.entries.get(id)
      if (one?.kind === 'folder' && !one.local_path && this.isLive(id)) return id
    }
    return undefined
  }
  foreign(id: string): boolean {
    const path = this.paths().get(id) ?? this.entries.get(id)?.local_path ?? ''
    return inForeignCopy(path)
  }
  isLive(id: string): boolean {
    const entry = this.shown().entries.get(id)
    return entry !== undefined && !entry.deleted
  }
  queue(one: Outboxed) {
    this.outbox.push(one)
    const shown = this.shownCache
    const paths = this.pathsCache
    const names = this.namesAt
    const loose = this.loose
    this.changed()
    if (!shown) return
    this.showing(shown, one)
    this.shownCache = shown
    const op = one.record.t === 'op' ? one.record.op : null
    if (!paths || !names || (op?.t !== 'create' && op?.t !== 'mkdir')) return
    this.namesAt = names
    if (!this.pathed(paths, shown, op.id)) {
      this.namesAt = null
      return
    }
    this.pathsCache = paths
    if (loose) this.loose = loose.add(op.id)
  }
  placedBy(op: Op, before: string | null, after: string | null): boolean {
    const had = this.ordering.positions.get(op.id)
    const pos = positionAfter(op, had, before, after)
    if (pos === had) return false
    if (pos === undefined) this.ordering.positions.delete(op.id)
    else this.ordering.positions.set(op.id, pos)
    this.repositioned = true
    return true
  }
  repositioned = false
  describedBy(id: string, patch: MetaPatch) {
    const had = this.ordering.meta.get(id)
    const meta = patched(had, patch)
    if (sameMeta(had, meta)) return
    if (meta === undefined) this.ordering.meta.delete(id)
    else this.ordering.meta.set(id, meta)
    this.repositioned = true
  }
  heardMeta(id: string, meta: ItemMeta | undefined) {
    const had = this.ordering.meta.get(id)
    if (sameMeta(had, meta)) return
    if (meta === undefined) this.ordering.meta.delete(id)
    else this.ordering.meta.set(id, meta)
    this.repositioned = true
  }
  answered(op: Op, result: OpResult): EntryRow[] {
    const touched: EntryRow[] = []
    if ('refused' in result || 'merged' in result) return touched
    const entry = this.entries.get(op.id)
    if (!entry) return touched
    if (op.t === 'delete') {
      entry.deleted = true
      this.unsure.delete(entry.id)
      const going = new Set([entry.id])
      for (let more = true; more;) {
        more = false
        for (const one of this.entries.values()) {
          if (going.has(one.id) || one.parent === null || !going.has(one.parent) || one.seq === null) continue
          going.add(one.id)
          more = true
          if (one.deleted) continue
          one.deleted = true
          this.unsure.add(one.id)
          touched.push(one)
        }
      }
    } else if (op.t === 'meta') {
      this.describedBy(op.id, op.meta)
    } else if ('parent' in result) {
      this.placedBy(op, entry.parent, result.parent)
      entry.parent = result.parent
      entry.name = result.name
      entry.deleted = false
      const passed = new Set<string>()
      for (let at = result.parent; at !== null && !passed.has(at);) {
        passed.add(at)
        const folder = this.entries.get(at)
        if (!folder) break
        if (folder.deleted && folder.seq !== null) {
          folder.deleted = false
          touched.push(folder)
        }
        at = folder.parent
      }
    }
    entry.seq ??= 0
    touched.push(entry)
    this.changed()
    return touched
  }
}
function positionAfter(op: Op, had: string | undefined, before: string | null, after: string | null) {
  if (op.t === 'place') return op.pos
  if ((op.t === 'move' || op.t === 'mkdir' || op.t === 'create') && op.pos !== undefined) {
    return op.pos
  }
  if (op.t === 'move' && before !== after) return undefined
  return had
}
export interface Settling {
  disk: Disk
  join: (root: string, path: string) => string
  keeps: (id: string) => boolean
  judged: (entry: EntryRow) => Promise<Read | null>
  forget: (id: string) => void
  busy?: (id: string) => boolean
}
const ASIDE = '.orden-moving-'
function aside(path: string, id: string): string {
  return joined(folderOf(path), `${ASIDE}${hash32(id).toString(36)}`)
}
export async function leftBehind(space: SpaceState, disk: Disk, full: (path: string) => string, folder: string) {
  for (let at = folder; at && !space.at(at) && disk.holds; at = folderOf(at)) {
    if ((await disk.holds(full(at)))?.length !== 0) return
    await disk.remove(full(at), 'folder').catch(() => undefined)
  }
}
export async function settle(space: SpaceState, how: Settling): Promise<EntryRow[]> {
  const wanted = space.paths()
  const moved = new Set<EntryRow>()
  const root = space.row.root
  const full = (path: string) => how.join(root, path)
  let unplaced = 0
  const lost = (entry: EntryRow) => {
    for (const one of [entry, ...(entry.kind === 'folder' ? space.inside(entry.local_path) : [])]) {
      one.local_path = ''
      moved.add(one)
    }
    unplaced += 1
  }
  const inHand = how.busy ?? (() => false)
  const busy = (id: string) => inHand(id) || space.settling.has(id)
  const lostFrom = async (entry: EntryRow, from: string) => {
    if (await how.disk.exists(full(from))) return
    if (entry.local_path === from && !busy(entry.id)) lost(entry)
  }
  const inside = (folder: string, path: string) => space.key(path).startsWith(space.key(`${folder}${SEP}`))
  const moves = async (entry: EntryRow, to: string) => {
    const from = entry.local_path
    const ids = [entry, ...(entry.kind === 'folder' ? space.inside(from) : [])].map((one) => one.id)
    if (!from || from === to || ids.some(busy)) return false
    const move = (async () => {
      await how.disk.move(full(from), full(to), entry.kind === 'folder' ? 'folder' : 'file')
      carry(space, entry, to, moved)
      for (const one of [...space.emptied].filter((path) => inside(from, path))) {
        space.emptied.delete(one)
        space.emptied.add(`${to}${one.slice(from.length)}`)
      }
      await leftBehind(space, how.disk, full, folderOf(from))
      return true
    })()
      .catch(() => false)
      .finally(() => {
        for (const id of ids) space.settling.delete(id)
      })
    for (const id of ids) space.settling.set(id, move)
    const done = await move
    if (!done) await lostFrom(entry, from)
    return done
  }
  const going = new Map<string, Read | null>()
  const toGo = async (entry: EntryRow): Promise<Read | 'folder' | null> => {
    if (entry.kind === 'folder') return entry.kind
    if (how.keeps(entry.id)) return null
    if (!going.has(entry.id)) going.set(entry.id, madeByAnother(entry) ? UNREAD : await how.judged(entry))
    return how.keeps(entry.id) ? null : (going.get(entry.id) ?? null)
  }
  const holdsKept = async (folder: string) => {
    for (const one of space.inside(folder)) if (!(await toGo(one))) return true
    return false
  }
  const removes = async (path: string, was: Read | 'folder' | null) => {
    if (!was) return false
    try {
      await how.disk.remove(full(path), was)
      await leftBehind(space, how.disk, full, folderOf(path))
      return true
    } catch {
      return !(await how.disk.exists(full(path)))
    }
  }
  const makes = async (path: string) => {
    try {
      await how.disk.mkdir(full(path))
      return true
    } catch {
      return false
    }
  }
  const slashed = (path: string) => space.key(path.replace(/\\/g, '/'))
  const strays = async (folder: string): Promise<boolean> => {
    if (!how.disk.holds) return false
    const there = await how.disk.holds(full(folder))
    if (there === null) return true
    const tracked = new Set(space.inside(folder).map((one) => slashed(full(one.local_path))))
    return there.some((one) => !tracked.has(slashed(one)))
  }
  const holdsOnly = async (folder: string, path: string) => {
    const there = how.disk.holds ? await how.disk.holds(full(folder)) : null
    const mine = slashed(full(path))
    const near = (one: string) => `${mine}/`.startsWith(`${one}/`) || one.startsWith(`${mine}/`)
    return there?.every((one) => near(slashed(one))) ?? false
  }
  const clears = async (folder: string) => {
    const tracked = space
      .inside(folder)
      .filter((one) => one.local_path !== folder && !hiddenPath(one.local_path))
      .sort((a, b) => depth(b.local_path) - depth(a.local_path))
    for (const one of tracked) {
      if (!(await how.disk.exists(full(one.local_path)))) continue
      if (one.kind !== 'folder' || !(await strays(one.local_path))) await removes(one.local_path, await toGo(one))
    }
  }
  const loose = space.looseIds()
  const looked = (): EntryRow[] => {
    if (!loose) return [...space.entries.values()]
    const out: EntryRow[] = []
    for (const id of loose) {
      const entry = space.entries.get(id)
      if (entry) out.push(entry)
    }
    return out
  }
  const leavesFirst = async (folder: string) => {
    for (const one of space.inside(folder).sort((a, b) => depth(a.local_path) - depth(b.local_path))) {
      const want = wanted.get(one.id)
      if (want === undefined || !inside(folder, one.local_path) || inside(folder, want)) continue
      const into = folderOf(want)
      const holder = space.at(into)
      if (into && (!holder?.local_path || wanted.get(holder.id) !== into)) continue
      if (!space.at(want) && !(await how.disk.exists(full(want)))) await moves(one, want)
    }
  }
  for (const entry of looked()) {
    if (!entry.local_path || wanted.has(entry.id) || busy(entry.id)) continue
    if (entry.kind !== 'folder' && how.keeps(entry.id)) continue
    if (entry.kind === 'folder') await leavesFirst(entry.local_path)
    if (
      entry.kind === 'folder' &&
      (space.inside(entry.local_path).some((one) => busy(one.id)) || (await holdsKept(entry.local_path)))
    )
      continue
    const mine =
      inForeignCopy(entry.local_path) || (hiddenPath(entry.local_path) && !nameOf(entry.local_path).startsWith(ASIDE))
    if (!mine && (await how.disk.exists(full(entry.local_path)))) {
      if (entry.kind === 'folder' && (await strays(entry.local_path))) await clears(entry.local_path)
      else if (!(await removes(entry.local_path, await toGo(entry)))) continue
    }
    if (entry.kind === 'folder') forgetUnder(space, entry.local_path, moved, how)
    entry.local_path = ''
    moved.add(entry)
    if (entry.kind !== 'folder') how.forget(entry.id)
  }
  const cleared = async (folder: string) => {
    for (let at = folder; at; at = folderOf(at)) {
      const holder = space.at(at)
      if (!holder || holder.kind === 'folder') continue
      if (busy(holder.id) || !(await moves(holder, aside(holder.local_path, holder.id)))) return false
    }
    return true
  }
  let owners: Map<string, string> | undefined
  const rooms = (folder: string) => {
    owners ??= new Map([...wanted].map(([id, path]) => [space.key(path), id]))
    for (let at = folder; at; at = folderOf(at)) {
      const room = space.at(at)
      if (room && space.key(wanted.get(room.id) ?? '') !== space.key(at)) return false
      if (!room && space.entries.get(owners.get(space.key(at)) ?? '')?.local_path) return false
    }
    return true
  }
  for (let round = 0; round <= space.entries.size; round += 1) {
    const due = looked()
      .filter((entry) => {
        const want = wanted.get(entry.id)
        if (busy(entry.id)) return false
        return entry.local_path && want !== undefined && entry.local_path !== want
      })
      .sort((a, b) => depth(a.local_path) - depth(b.local_path))
    if (!due.length) break
    const arriving = new Set(
      due.filter((one) => one.kind === 'folder').map((one) => space.key(wanted.get(one.id) ?? '')),
    )
    const waits = (want: string) => {
      for (let at = folderOf(want); at; at = folderOf(at)) {
        if (arriving.has(space.key(at))) return true
      }
      return false
    }
    let progress = 0
    const unplacedBefore = unplaced
    for (const entry of due) {
      const want = wanted.get(entry.id)
      if (want === undefined || !entry.local_path || entry.local_path === want) continue
      if (space.key(want).startsWith(space.key(`${entry.local_path}${SEP}`))) {
        const out = aside(entry.local_path, entry.id)
        if (!(await moves(entry, out))) continue
        progress += 1
        continue
      }
      if (waits(want)) continue
      const holder = space.at(want)
      if (holder && holder !== entry && busy(holder.id)) continue
      if (holder && holder !== entry) {
        const out = aside(holder.local_path, holder.id)
        if (!(await moves(holder, out))) continue
      } else if (!holder && (await how.disk.exists(full(want)))) {
        if (inside(want, entry.local_path) && (await holdsOnly(want, entry.local_path))) {
          if (await moves(entry, aside(want, entry.id))) progress += 1
          continue
        }
        const orphan = [...space.emptied].find((one) => space.key(one) === space.key(want))
        if (orphan !== undefined && entry.kind === 'folder' && (await how.disk.holds?.(full(want)))) {
          space.emptied.delete(orphan)
          space.emptied.add(entry.local_path)
          entry.local_path = want
          moved.add(entry)
          progress += 1
          arriving.delete(space.key(want))
          continue
        }
        const held = orphan === undefined ? null : await how.disk.holds?.(full(orphan))
        if (orphan === undefined || held?.length !== 0 || !(await removes(orphan, 'folder'))) {
          if (!busy(entry.id)) await lostFrom(entry, entry.local_path)
          continue
        }
        space.emptied.delete(orphan)
      }
      if (!(await cleared(folderOf(want)))) continue
      if (!rooms(folderOf(want))) continue
      if (!(await makes(folderOf(want)))) continue
      if (!(await moves(entry, want))) continue
      progress += 1
      if (entry.kind === 'folder') arriving.delete(space.key(want))
    }
    if (!progress && unplaced === unplacedBefore) break
  }
  const folders = looked()
    .filter((entry) => entry.kind === 'folder' && !entry.local_path && wanted.has(entry.id))
    .sort((a, b) => depth(wanted.get(a.id) ?? '') - depth(wanted.get(b.id) ?? ''))
  for (const entry of folders) {
    const want = space.placeOf(entry.id)
    if (want === undefined || entry.local_path || !(await cleared(want)) || space.at(want)) continue
    if (!(await makes(want))) continue
    entry.local_path = want
    moved.add(entry)
  }
  const unsettled = looked().filter((entry) => {
    const want = wanted.get(entry.id)
    if (!entry.local_path) return want !== undefined && entry.kind === 'folder'
    return want !== entry.local_path
  })
  if (moved.size) space.changed()
  else space.settledBut(wanted, unsettled)
  return [...moved]
}
function depth(path: string): number {
  return path.split(SEP).length
}
function carry(space: SpaceState, entry: EntryRow, to: string, moved: Set<EntryRow>) {
  const from = entry.local_path
  if (entry.kind === 'folder') {
    for (const one of space.inside(from)) {
      if (one === entry) continue
      one.local_path = `${to}${one.local_path.slice(from.length)}`
      moved.add(one)
    }
  }
  entry.local_path = to
  moved.add(entry)
}
function forgetUnder(space: SpaceState, folder: string, moved: Set<EntryRow>, how: Settling) {
  for (const one of space.inside(folder)) {
    one.local_path = ''
    moved.add(one)
    if (one.kind !== 'folder') how.forget(one.id)
  }
}
function madeByAnother(entry: EntryRow): boolean {
  return entry.kind === 'url' && entry.deleted && entry.name === entry.id
}
