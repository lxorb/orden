import type { Read } from '@orden/contracts'
import { freePath } from '@orden/markdown/paths'
import {
  isForeignCopy,
  isOwnFile,
  hash32,
  patched,
  sameMeta,
  byPosition,
  applyOp,
  nameKey,
  treeState,
  unownedNames,
  type OpResult,
  type Op,
  type ItemMeta,
  type TreeEntry,
  type TreeState,
} from '@orden/sync-core'
import { isReserved, keptShaped, type RootId } from '../../platform/src/api'
import { holdsDocument } from './kinds'

const hiddenName = (name: string) => name.startsWith('.') && !isOwnFile(name)
export const hiddenPath = (path: string) => path.split(/[\\/]/).some(hiddenName)
import {
  type Doing,
  doingKey,
  doingRow,
  emptiedKey,
  emptiedRow,
  emptyOrdering,
  type Gone,
  goneKey,
  goneRow,
  type Keeping,
  madeBy,
  type OpRecord,
  keepingRow,
  keepKey,
  type Ordering,
  orderingRow,
  orderKey,
  type Outgoing,
  outgoingBytes,
  Tracked,
  TrackedSet,
  unsureKey,
  unsureRow,
  usedOneKey,
  usedOneRow,
} from './records'
import type { EntryRow, OutboxRow, Rows, SpaceRow, TableName } from './store'
import { type Bare, type Looks, RootDisk } from './root-disk'
import { ChangedSince, UNREAD, type World } from './world'
export interface Outboxed {
  readonly row: OutboxRow
  readonly record: Outgoing
}
export interface Queued extends OpRecord {
  one: Outboxed
}
export const opIn = (one: Outboxed): Queued[] => (one.record.t === 'op' ? [{ one, ...one.record }] : [])
function sentFirst(ones: readonly Outboxed[]): Outboxed[] {
  const sent = ({ record }: Outboxed) => record.t === 'op' && record.sent === true
  return [...ones.filter(sent), ...ones.filter((one) => !sent(one))]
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
const ALIASES: readonly [RegExp, string][] = [
  [/^(?:\\\\|\/\/)\?[\\/]UNC[\\/]/i, '//'],
  [/^(?:\\\\|\/\/)\?[\\/]/, ''],
  [/^\/private(?=\/(?:var|tmp|etc)(?:\/|$))/, ''],
  [/^\/data\/user\/0(?=\/|$)/, '/data/data'],
]
function canonical(path: string): string {
  return ALIASES.reduce((out, [from, to]) => out.replace(from, to), path)
}
export function norm(root: string, value: string): string {
  const plain = canonical(value)
  const windows = windowsPath(canonical(root))
  return (windows ? plain.replace(/\\/g, '/').replace(/^[a-z]:/, (drive) => drive.toUpperCase()) : plain).replace(
    /\/+$/,
    '',
  )
}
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
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.byteLength === b.byteLength && a.every((byte, at) => byte === b[at])
}
const touched = (one: Doing): string[] => [...('from' in one ? [one.from] : []), ...('to' in one ? [one.to] : [])]
const adds = (one: Doing) => one.t === 'write' || one.t === 'make'
export type Act = <T>(id: string, doing: Doing, run: (disk: RootDisk) => Promise<T>) => Promise<T>
export type Owe = <T extends TableName>(table: T, key: string, now?: () => Rows[T] | null | undefined) => void
export class SpaceState {
  readonly disk: Looks
  private readonly hands: RootDisk
  private readonly rows = new Map<string, EntryRow>()
  readonly entries: ReadonlyMap<string, EntryRow> = this.rows
  private waiting: Outboxed[]
  readonly gone: Gone = new Map()
  readonly keeping: Keeping = {
    on: false,
    going: new TrackedSet(() => this.keeps({})),
    used: new Tracked((id) =>
      this.owe('meta', usedOneKey(this.id, id), () => usedOneRow(this.id, id, this.keeping.used.get(id))),
    ),
  }
  reorders = 0
  lostCheckedAt = -Infinity
  readonly emptied: Set<string> = new TrackedSet(() =>
    this.owe('meta', emptiedKey(this.id), () => emptiedRow(this.id, this.emptied)),
  )
  readonly unsure: Set<string> = new TrackedSet(() =>
    this.owe('meta', unsureKey(this.id), () => unsureRow(this.id, this.unsure)),
  )
  readonly rootId: RootId | null = null
  readonly left: RootId | undefined
  readonly settling = new Map<string, Promise<unknown>>()
  private readonly ending = new Map<string, Promise<void>>()
  readonly doing = new Tracked<Doing>((id) =>
    this.owe('meta', doingKey(this.id, id), () => doingRow(this.id, id, this.doing.get(id))),
  )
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
    private own: SpaceRow,
    entries: readonly EntryRow[],
    outbox: readonly Outboxed[],
    private readonly device: string,
    private readonly world: Pick<World, 'platform' | 'foldsCase' | 'lazy' | 'join'> & Bare,
    readonly ordering: Ordering = emptyOrdering(),
    private readonly lastByMe: (id: string) => boolean = () => false,
    private readonly owe: Owe = () => undefined,
    private readonly commit: () => Promise<void> = () => Promise.resolve(),
  ) {
    this.hands = new RootDisk(world, this)
    this.disk = this.hands
    for (const row of entries) {
      this.rows.set(row.id, row)
      this.hold(row.id, row.local_path)
    }
    this.waiting = sentFirst(outbox)
  }
  get id(): string {
    return this.row.space_id
  }
  get row(): SpaceRow {
    return this.own
  }
  full(path: string): string {
    return this.world.join(this.row.root, path)
  }
  says(to: Partial<SpaceRow>): void {
    this.own = { ...this.own, ...to }
    this.owe('spaces', this.id, () => this.own)
  }
  keeps(to: Partial<Pick<Keeping, 'on' | 'refused'>>): void {
    Object.assign(this.keeping, to)
    this.owe('meta', keepKey(this.id), () => keepingRow(this.id, this.keeping))
  }
  reordered(): void {
    this.reorders += 1
    this.owe('meta', orderKey(this.id), () => orderingRow(this.id, this.ordering))
  }
  goneChanged(): void {
    this.owe('meta', goneKey(this.id), () => goneRow(this.id, this.gone))
  }
  add(entry: EntryRow): void {
    const from = this.rows.get(entry.id)?.local_path ?? ''
    this.rows.set(entry.id, entry)
    this.placed(entry.id, from, entry.local_path)
  }
  put(entry: EntryRow, to: Partial<EntryRow>): void {
    const from = entry.local_path
    Object.assign(entry, to)
    if (this.rows.get(entry.id) === entry) this.placed(entry.id, from, entry.local_path)
  }
  leftOver(): [string, Doing][] {
    return [...this.doing].filter(([id]) => !this.ending.has(id))
  }
  private meet(a: string, b: string): boolean {
    const [one, other] = [`${this.key(a)}${SEP}`, `${this.key(b)}${SEP}`]
    return one.startsWith(other) || other.startsWith(one)
  }
  unjudged(path: string): boolean {
    return this.leftOver().some(([, one]) => this.touches(one, path))
  }
  landing(path: string): boolean {
    return (
      !this.heldAt(path) && [...this.doing.values()].some((one) => 'to' in one && this.key(one.to) === this.key(path))
    )
  }
  private touches(one: Doing, path: string): boolean {
    return touched(one).some((at) => this.meet(at, path))
  }
  changing(path: string): Promise<void> | undefined {
    for (const [id, one] of this.doing) {
      const ends = this.ending.get(id)
      if (ends && this.touches(one, path)) return ends
    }
    return undefined
  }
  async rowStands(path: string): Promise<void> {
    const ends = () => this.ending.get(this.heldAt(path)?.id ?? '')
    for (let one = ends(); one; one = ends()) await one
  }
  private inTheWay(as: string, doing: Doing, own: ReadonlySet<string>): string | undefined {
    for (const [id, one] of this.doing) {
      if (own.has(id)) continue
      if (id === as) return id
      const apart = adds(one) && adds(doing)
      const meet = (a: string, b: string) => (apart ? this.key(a) === this.key(b) : this.meet(a, b))
      if (touched(doing).some((a) => touched(one).some((b) => meet(a, b)))) return id
    }
    return undefined
  }
  async noted<T>(work: (act: Act) => Promise<T>, waits = false): Promise<T> {
    const own = new Set<string>()
    let over: () => void = () => undefined
    const ends = new Promise<void>((resolve) => (over = resolve))
    const act: Act = async (id, doing, run) => {
      for (let one = this.inTheWay(id, doing, own); one; one = this.inTheWay(id, doing, own)) {
        const over = this.ending.get(one)
        if (!waits || !over) throw new ChangedSince(touched(doing).join())
        await over
      }
      own.add(id)
      this.ending.set(id, ends)
      this.doing.set(id, doing)
      await this.commit()
      return await run(this.hands)
    }
    try {
      return await work(act)
    } finally {
      for (const id of own) {
        this.ending.delete(id)
        this.doing.delete(id)
      }
      over()
    }
  }
  changes<T>(id: string, doing: Doing, run: (disk: RootDisk) => Promise<T>): Promise<T> {
    return this.noted((act) => act(id, doing, run))
  }
  async placing<T>(ids: readonly string[], work: (act: Act) => Promise<T>): Promise<T> {
    const taken = () => ids.flatMap((id) => this.settling.get(id) ?? []).at(0)
    for (let at = taken(); at; at = taken()) await at
    const mine = this.noted(work)
    const settled = mine.catch(() => undefined)
    for (const id of ids) this.settling.set(id, settled)
    try {
      return await mine
    } finally {
      for (const id of ids) this.settling.delete(id)
    }
  }
  leaves(entry: EntryRow, run: (disk: RootDisk) => Promise<void>): Promise<boolean> {
    const from = entry.local_path
    const at = (local_path: string) => {
      this.put(entry, { local_path })
      this.changed()
    }
    return this.placing([entry.id], async (act) => {
      if (entry.local_path !== from) return false
      at('')
      try {
        await act(entry.id, { t: 'remove', from }, run)
        return true
      } catch (error) {
        at(from)
        throw error
      }
    })
  }
  drop(id: string): void {
    const had = this.rows.get(id)
    if (!had) return
    this.rows.delete(id)
    this.placed(id, had.local_path, '')
  }
  private placed(id: string, from: string, to: string): void {
    if (from !== to) {
      this.unhold(id, from)
      this.hold(id, to)
      this.loose?.add(id)
    }
    this.owe('entries', id, () => {
      const row = this.rows.get(id)
      return row && { ...row }
    })
  }
  get outbox(): readonly Outboxed[] {
    return this.waiting
  }
  set outbox(ones: readonly Outboxed[]) {
    const had = new Set(this.waiting)
    const has = new Set(ones)
    for (const one of had) if (!has.has(one)) this.owe('outbox', one.row.op_id)
    for (const one of has) if (!had.has(one)) this.owe('outbox', one.row.op_id, () => one.row)
    this.waiting = sentFirst(ones)
    this.changed()
  }
  ops(id?: string): Queued[] {
    const about = ({ record }: Outboxed) => id === undefined || (record.t === 'op' && record.op.id === id)
    return this.waiting.filter(about).flatMap(opIn)
  }
  unqueue(ones: Iterable<Outboxed>): void {
    const done = new Set(ones)
    this.outbox = this.waiting.filter((one) => !done.has(one))
  }
  reword(one: Outboxed, record: Outgoing, op_id = one.row.op_id): void {
    const op = outgoingBytes(record)
    const { row } = one
    const same = row.op_id === op_id && sameBytes(row.op, op)
    Object.assign(one, { record, row: same ? row : { ...row, op_id, op } })
    if (same || !this.waiting.includes(one)) return
    if (row.op_id !== op_id) this.owe('outbox', row.op_id)
    this.owe('outbox', op_id, () => one.row)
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
    for (const { op } of this.ops()) this.showing(state, op)
    this.shownCache = state
    return state
  }
  private showing(state: TreeState, queued: Op) {
    const op = { ...queued }
    if (madeBy(op)) delete op.mergeable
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
      const at = this.entries.get(parent ?? '')?.local_path ?? ''
      const lies = ({ id, name }: TreeEntry) =>
        this.key(this.entries.get(id)?.local_path ?? '') === this.key(joined(at, this.spelled(name)))
      const first = own.size < siblings.length ? siblings.filter(lies) : []
      for (const entry of new Set([...first, ...siblings])) {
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
  belongsAt(entry: EntryRow): string | undefined {
    return entry.local_path || this.placeOf(entry.id)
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
  knownAt(path: string): EntryRow | null {
    return this.heldAt(path) ?? this.listedAt(path)
  }
  heldAt(path: string): EntryRow | null {
    const wanted = this.key(path)
    const held = this.holding.get(wanted)
    if (held?.size === 1) {
      const [id] = held
      return (id === undefined ? undefined : this.entries.get(id)) ?? null
    }
    if (held) {
      for (const entry of this.entries.values()) {
        if (entry.local_path && this.key(entry.local_path) === wanted) return entry
      }
    }
    return null
  }
  private listedAt(path: string): EntryRow | null {
    if (!this.keepsFew) return null
    for (const id of this.wantedAt(path)) {
      const entry = this.entries.get(id)
      if (entry && !entry.local_path && entry.seq !== null && holdsDocument(entry.kind)) return entry
    }
    return null
  }
  awaitedAt(path: string): EntryRow | null {
    for (const id of this.shownKeys().get(this.key(path)) ?? []) {
      const entry = this.entries.get(id)
      if (!entry || entry.kind === 'folder' || entry.local_path || entry.seq === null) continue
      if (this.isLive(id)) return entry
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
  allHeldAt(path: string): EntryRow[] {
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
    for (let at = path; at; at = folderOf(at)) near.push(...this.allHeldAt(at))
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
    const entry = this.heldAt(path)
    if (entry) return entry.kind === 'folder' && (!entry.deleted || this.isLive(entry.id)) ? entry.id : undefined
    for (const id of this.shownKeys().get(this.key(path)) ?? []) {
      const one = this.entries.get(id)
      if (one?.kind === 'folder' && !one.local_path && this.isLive(id)) return id
    }
    return undefined
  }
  leavesOut(path: string): boolean {
    const owned = (at: string) => this.isLive(this.heldAt(at)?.id ?? '') || this.wantedAt(at).length > 0
    return unownedNames(path, owned).some(isForeignCopy)
  }
  isLive(id: string): boolean {
    const entry = this.shown().entries.get(id)
    return entry !== undefined && !entry.deleted
  }
  queue(one: Outboxed) {
    this.waiting.push(one)
    this.owe('outbox', one.row.op_id, () => one.row)
    if (one.record.t !== 'op') return
    const { op } = one.record
    const shown = this.shownCache
    const paths = this.pathsCache
    const names = this.namesAt
    const loose = this.loose
    this.changed()
    if (!shown) return
    this.showing(shown, op)
    this.shownCache = shown
    if (!paths || !names || !madeBy(op)) return
    this.namesAt = names
    if (!this.pathed(paths, shown, op.id)) {
      this.namesAt = null
      return
    }
    this.pathsCache = paths
    if (loose) this.loose = loose.add(op.id)
  }
  heardPos(id: string, pos: string | undefined) {
    if (pos === this.ordering.positions.get(id)) return
    if (pos === undefined) this.ordering.positions.delete(id)
    else this.ordering.positions.set(id, pos)
    this.reordered()
  }
  heardMeta(id: string, meta: ItemMeta | undefined) {
    if (sameMeta(this.ordering.meta.get(id), meta)) return
    if (meta === undefined) this.ordering.meta.delete(id)
    else this.ordering.meta.set(id, meta)
    this.reordered()
  }
  answered(op: Op, result: OpResult): void {
    if ('refused' in result || 'merged' in result) return
    const entry = this.entries.get(op.id)
    if (!entry) return
    if (op.t === 'delete') {
      this.put(entry, { deleted: true })
      this.unsure.delete(entry.id)
      const going = new Set([entry.id])
      for (let more = true; more;) {
        more = false
        for (const one of this.entries.values()) {
          if (going.has(one.id) || one.parent === null || !going.has(one.parent) || one.seq === null) continue
          going.add(one.id)
          more = true
          if (one.deleted) continue
          this.put(one, { deleted: true })
          this.unsure.add(one.id)
        }
      }
    } else if (op.t === 'meta') {
      this.heardMeta(op.id, patched(this.ordering.meta.get(op.id), op.meta))
    } else if ('parent' in result) {
      this.heardPos(op.id, positionAfter(op, this.ordering.positions.get(op.id), entry.parent, result.parent))
      this.put(entry, { parent: result.parent, name: result.name, deleted: false })
      const passed = new Set<string>()
      for (let at = result.parent; at !== null && !passed.has(at);) {
        passed.add(at)
        const folder = this.entries.get(at)
        if (!folder) break
        if (folder.deleted && folder.seq !== null) this.put(folder, { deleted: false })
        at = folder.parent
      }
    }
    this.put(entry, { seq: entry.seq ?? 0 })
    this.changed()
  }
}
function positionAfter(op: Op, had: string | undefined, before: string | null, after: string | null) {
  if (op.t === 'place') return op.pos
  if ((op.t === 'move' || madeBy(op)) && op.pos !== undefined) return op.pos
  if (op.t === 'move' && before !== after) return undefined
  return had
}
export interface Settling {
  keeps: (id: string) => boolean
  judged: (entry: EntryRow) => Promise<Read | null>
  forget: (id: string) => void
  busy?: (id: string) => boolean
}
export const FORMER_ASIDE = /^\.(?:orden|nib)-moving-(?=.)(?:([0-9a-z]+)(?:-(?=.)|$))?(.*)$/
export const movingMark = (hash: string) => `(moving ${hash})`
const ownHidden = (path: string) => path.split(/[\\/]/).some((name) => hiddenName(name) && !FORMER_ASIDE.test(name))
const ASIDE_KEEPS = 40
function aside(entry: EntryRow, at: string): string {
  const mark = ` ${movingMark(hash32(entry.id).toString(36))}`
  const name = nameOf(entry.local_path).replace(/^\.+/, '')
  const end = entry.kind === 'folder' ? '' : (/\.[^\s.]{1,16}$/.exec(name)?.[0] ?? '')
  const stem = name.slice(0, name.length - end.length)
  const short = stem.endsWith(mark) ? stem.slice(0, -mark.length) : Array.from(stem).slice(0, ASIDE_KEEPS).join('')
  return joined(folderOf(at), `${short}${mark}${end}`)
}
export async function leftBehind(space: SpaceState, folder: string) {
  const { disk } = space
  for (let at = folder; at && !space.heldAt(at); at = folderOf(at)) {
    if ((await disk.holds(space.full(at)))?.length !== 0) return
    await disk.rmdir(space.full(at)).catch(() => undefined)
  }
}
export async function settle(space: SpaceState, how: Settling): Promise<EntryRow[]> {
  const wanted = space.paths()
  const moved = new Set<EntryRow>()
  const { disk } = space
  const full = (path: string) => space.full(path)
  let unplaced = 0
  const withInside = (entry: EntryRow) => [entry, ...(entry.kind === 'folder' ? space.inside(entry.local_path) : [])]
  const lost = (entry: EntryRow) => {
    for (const one of withInside(entry)) {
      space.put(one, { local_path: '' })
      moved.add(one)
    }
    unplaced += 1
  }
  const inHand = how.busy ?? (() => false)
  const busy = (id: string) => inHand(id) || space.settling.has(id)
  const lostFrom = async (entry: EntryRow, from: string) => {
    if (await disk.exists(full(from))) return
    if (entry.local_path === from && !busy(entry.id)) lost(entry)
  }
  const inside = (folder: string, path: string) => space.key(path).startsWith(space.key(`${folder}${SEP}`))
  const places = (entry: EntryRow, work: (act: Act) => Promise<boolean>) =>
    space
      .placing(
        withInside(entry).map((one) => one.id),
        work,
      )
      .catch(() => false)
  const still = (entry: EntryRow, to: string) => space.paths().get(entry.id) === to
  const moves = async (entry: EntryRow, to: string, holds = () => still(entry, to)) => {
    const from = entry.local_path
    if (!from || from === to || withInside(entry).some((one) => busy(one.id))) return false
    const move = async (act: Act) => {
      if (!holds()) return false
      const kind = entry.kind === 'folder' ? 'folder' : 'file'
      await act(entry.id, { t: 'move', from, to }, (hands) => hands.move(full(from), full(to), kind))
      carry(space, entry, to, moved)
      for (const one of [...space.emptied].filter((path) => inside(from, path))) {
        space.emptied.delete(one)
        space.emptied.add(`${to}${one.slice(from.length)}`)
      }
      await leftBehind(space, folderOf(from))
      return true
    }
    const done = await places(entry, move)
    if (!done) await lostFrom(entry, from)
    return done
  }
  const stepsAside = (entry: EntryRow, at = entry.local_path) => moves(entry, aside(entry, at), () => true)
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
  const removes = async (path: string, remove: () => Promise<void>) => {
    try {
      await remove()
      await leftBehind(space, folderOf(path))
      return true
    } catch {
      return !(await disk.exists(full(path)))
    }
  }
  const gives = (one: EntryRow) => {
    space.put(one, { local_path: '' })
    moved.add(one)
    if (one.kind !== 'folder' && !how.keeps(one.id)) how.forget(one.id)
  }
  const left = (entry: EntryRow) => {
    for (const one of entry.local_path ? withInside(entry) : []) gives(one)
  }
  const takes = async (entry: EntryRow) => {
    const path = entry.local_path
    const was = await toGo(entry)
    const stays = (one: EntryRow) => inHand(one.id) || space.paths().has(one.id)
    await places(entry, async (act) => {
      if (!path || !was || entry.local_path !== path || withInside(entry).some(stays)) return false
      const gone = act(entry.id, { t: 'remove', from: path }, (hands) =>
        removes(path, () => (was === 'folder' ? hands.rmdir(full(path)) : hands.remove(full(path), was))),
      )
      const went = (await gone) || (was === 'folder' && (await strays(path)))
      if (went) left(entry)
      return went
    })
  }
  const makes = async (path: string, still = () => true, made: () => void = () => undefined) => {
    const there = await disk.folder(full(path))
    if (!still()) return false
    if (there) {
      made()
      return true
    }
    const make = async (hands: RootDisk) => {
      await hands.mkdir(full(path))
      made()
      return true
    }
    return space.changes(`:${path}`, { t: 'make', to: path }, make).catch(() => false)
  }
  const slashed = (path: string) => space.key(path.replace(/\\/g, '/'))
  const strays = async (folder: string): Promise<boolean> => {
    const there = await disk.holds(full(folder))
    if (there === null) return true
    const tracked = new Set(space.inside(folder).map((one) => slashed(full(one.local_path))))
    return there.some((one) => !tracked.has(slashed(one)))
  }
  const holdsOnly = async (folder: string, path: string) => {
    const there = await disk.holds(full(folder))
    const mine = slashed(full(path))
    const near = (one: string) => `${mine}/`.startsWith(`${one}/`) || one.startsWith(`${mine}/`)
    return there?.every((one) => near(slashed(one))) ?? false
  }
  const clears = async (folder: EntryRow) => {
    const tracked = space
      .inside(folder.local_path)
      .filter((one) => !ownHidden(one.local_path))
      .sort((a, b) => depth(b.local_path) - depth(a.local_path))
    for (const one of [...tracked, folder]) if (await disk.exists(full(one.local_path))) await takes(one)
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
      const holder = space.heldAt(into)
      if (into && (!holder || wanted.get(holder.id) !== into)) continue
      if (!space.heldAt(want) && !(await disk.exists(full(want)))) await moves(one, want)
    }
  }
  for (const entry of looked()) {
    if (!entry.local_path || wanted.has(entry.id) || busy(entry.id)) continue
    if (entry.kind !== 'folder' && how.keeps(entry.id)) continue
    if (space.allHeldAt(entry.local_path).some((one) => wanted.get(one.id) === one.local_path)) {
      gives(entry)
      continue
    }
    if (entry.kind === 'folder') await leavesFirst(entry.local_path)
    if (
      entry.kind === 'folder' &&
      (space.inside(entry.local_path).some((one) => busy(one.id)) || (await holdsKept(entry.local_path)))
    )
      continue
    const mine = space.leavesOut(entry.local_path) || ownHidden(entry.local_path)
    if (mine || !(await disk.exists(full(entry.local_path)))) left(entry)
    else await (entry.kind === 'folder' ? clears(entry) : takes(entry))
  }
  const cleared = async (folder: string) => {
    for (let at = folder; at; at = folderOf(at)) {
      const holder = space.heldAt(at)
      if (!holder || holder.kind === 'folder') continue
      if (busy(holder.id) || !(await stepsAside(holder))) return false
    }
    return true
  }
  let owners: Map<string, string> | undefined
  const rooms = (folder: string) => {
    owners ??= new Map([...wanted].map(([id, path]) => [space.key(path), id]))
    for (let at = folder; at; at = folderOf(at)) {
      const room = space.heldAt(at)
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
        if (!(await stepsAside(entry))) continue
        progress += 1
        continue
      }
      if (waits(want)) continue
      const holder = space.heldAt(want)
      if (holder && holder !== entry && busy(holder.id)) continue
      if (holder && holder !== entry) {
        if (!(await stepsAside(holder))) continue
      } else if (!holder && (await disk.exists(full(want)))) {
        if (inside(want, entry.local_path) && (await holdsOnly(want, entry.local_path))) {
          if (await stepsAside(entry, want)) progress += 1
          continue
        }
        const orphan = [...space.emptied].find((one) => space.key(one) === space.key(want))
        if (entry.kind === 'folder' && (await disk.holds(full(want))) && !busy(entry.id)) {
          if (orphan !== undefined) space.emptied.delete(orphan)
          space.emptied.add(entry.local_path)
          space.put(entry, { local_path: want })
          moved.add(entry)
          progress += 1
          arriving.delete(space.key(want))
          continue
        }
        const held = orphan === undefined ? null : await disk.holds(full(orphan))
        if (orphan === undefined || held?.length !== 0 || !(await removes(orphan, () => disk.rmdir(full(orphan))))) {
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
    if (want === undefined || !(await cleared(want))) continue
    const free = () => !inHand(entry.id) && !entry.local_path && !space.heldAt(want) && space.placeOf(entry.id) === want
    const made = () => {
      space.put(entry, { local_path: want })
      moved.add(entry)
    }
    await space.placing([entry.id], () => makes(want, free, made))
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
export function carry(space: SpaceState, entry: EntryRow, to: string, moved: Set<EntryRow>) {
  const from = entry.local_path
  if (entry.kind === 'folder') {
    for (const one of space.inside(from)) {
      if (one === entry) continue
      space.put(one, { local_path: `${to}${one.local_path.slice(from.length)}` })
      moved.add(one)
    }
  }
  space.put(entry, { local_path: to })
  moved.add(entry)
}
function madeByAnother(entry: EntryRow): boolean {
  return entry.kind === 'url' && entry.deleted && entry.name === entry.id
}
