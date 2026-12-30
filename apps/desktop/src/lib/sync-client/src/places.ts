import { freePath } from '@orden/markdown/paths'
import {
  isForeignCopy,
  isOwnFile,
  isPad,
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

export const hiddenName = (name: string) => name.startsWith('.') && !isOwnFile(name)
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
  TrackedPaths,
  TrackedSet,
  unsureKey,
  unsureRow,
  usedOneKey,
  usedOneRow,
} from './records'
import type { EntryRow, OutboxRow, Rows, SpaceRow, TableName } from './store'
import type { Refusal } from './pass'
import { type Bare, type Looks, RootDisk } from './root-disk'
import { ChangedSince, type World } from './world'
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
export const rerooted = (path: string, from: string, to: string): string =>
  [to, ...path.split(SEP).slice(from.split(SEP).length)].join(SEP)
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
const SHOWN = ['kind', 'parent', 'name', 'deleted', 'seq'] as const
function sameShown(was: EntryRow | undefined, now: EntryRow | undefined): boolean {
  const [had, has] = [was, now].map((one) => (one?.seq == null ? undefined : one))
  return SHOWN.every((field) => had?.[field] === has?.[field])
}
const touched = (one: Doing): string[] => [...('from' in one ? [one.from] : []), ...('to' in one ? [one.to] : [])]
const adds = (one: Doing) => one.t === 'write' || one.t === 'make'
interface Placement {
  of: Map<string, string>
  names: Map<string | null, { taken: Set<string>; own: Set<string> }>
  keys?: Map<string, string[]>
}
interface View {
  state: TreeState
  paths?: Placement
  placed?: Map<string, { folder: string; names: string[] }>
}
export type Act = <T>(id: string, doing: Doing, run: (disk: RootDisk) => Promise<T>) => Promise<T>
export type Owe = <T extends TableName>(table: T, key: string, now?: () => Rows[T] | null | undefined) => void
export interface Went {
  readonly from: string
  readonly to: string
}
export interface Saved {
  words: string
  over: string
}
export class SpaceState {
  readonly disk: Looks
  private readonly hands: RootDisk
  private readonly rows = new Map<string, EntryRow>()
  readonly entries: ReadonlyMap<string, EntryRow> = this.rows
  private waiting: Outboxed[]
  readonly gone: Gone = new Map()
  readonly keeping: Keeping = {
    on: false,
    going: this.tracked<string>(() => this.keeps({})),
    used: new Tracked((id) =>
      this.owe('meta', usedOneKey(this.id, id), () => usedOneRow(this.id, id, this.keeping.used.get(id))),
    ),
  }
  readonly refusals = new Map<string, Refusal>()
  readonly saved = new Map<string, Saved>()
  readonly unstacked = new Set<string>()
  news = true
  heardOut = false
  reorders = 0
  moves = 0
  lostCheckedAt = -Infinity
  readonly emptied = this.tracked<true>(() =>
    this.owe('meta', emptiedKey(this.id), () => emptiedRow(this.id, this.emptied)),
  )
  readonly unsure: Set<string> = new TrackedSet(() =>
    this.owe('meta', unsureKey(this.id), () => unsureRow(this.id, this.unsure)),
  )
  readonly rootId: RootId | null = null
  folderGone = false
  readonly returning = new Map<string, string | null>()
  readonly left: RootId | undefined
  readonly settling = new Map<string, Promise<unknown>>()
  private readonly ending = new Map<string, Promise<void>>()
  readonly doing = new Tracked<Doing>((id) =>
    this.owe('meta', doingKey(this.id, id), () => doingRow(this.id, id, this.doing.get(id))),
  )
  private view: View | null = null
  private readonly positions: Map<string, string>
  private readonly meta: Map<string, ItemMeta>
  private readonly holding = new Map<string, Set<string>>()
  private readonly within = new Map<string, Set<string>>()
  private readonly keys = new Map<string, string>()
  constructor(
    private own: SpaceRow,
    entries: readonly EntryRow[],
    outbox: readonly Outboxed[],
    private readonly device: string,
    private readonly world: Pick<World, 'platform' | 'foldsCase' | 'lazy' | 'join'> & Bare,
    private order: Ordering = emptyOrdering(),
    private readonly lastByMe: (id: string) => boolean = () => false,
    private readonly owe: Owe = () => undefined,
    private readonly commit: () => Promise<void> = () => Promise.resolve(),
    private readonly went: Went[] = [],
    private readonly stands: (id: string) => void = () => undefined,
  ) {
    this.hands = new RootDisk(world, this)
    this.disk = this.hands
    for (const row of entries) {
      this.rows.set(row.id, row)
      this.hold(row.id, row.local_path)
    }
    this.waiting = sentFirst(outbox)
    this.positions = new Map(order.positions)
    this.meta = new Map(order.meta)
    this.order = { ...order, positions: this.positions, meta: this.meta }
  }
  private tracked<V>(told: () => void): TrackedPaths<V> {
    return new TrackedPaths((path) => this.key(path), told)
  }
  newsCame(): void {
    this.news = true
    this.heardOut = false
  }
  get ordering(): Ordering {
    return this.order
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
    this.view = null
    this.owe('spaces', this.id, () => this.own)
  }
  keeps(to: Partial<Pick<Keeping, 'on' | 'refused'>>): void {
    Object.assign(this.keeping, to)
    this.owe('meta', keepKey(this.id), () => keepingRow(this.id, this.keeping))
  }
  orders(on: boolean, describes: boolean): void {
    if (this.order.on === on && this.order.describes === describes) return
    this.order = { ...this.order, on, describes }
    this.reordered()
  }
  private reordered(): void {
    this.reorders += 1
    this.view = null
    this.owe('meta', orderKey(this.id), () => orderingRow(this.id, this.ordering))
  }
  goneChanged(): void {
    this.owe('meta', goneKey(this.id), () => goneRow(this.id, this.gone))
  }
  add(entry: EntryRow): void {
    const was = this.rows.get(entry.id)
    this.rows.set(entry.id, entry)
    this.placed(entry.id, was, entry)
  }
  put(entry: EntryRow, to: Partial<EntryRow>): void {
    const was = { ...entry }
    Object.assign(entry, to, to.local_path === '' ? { mark: '' } : {})
    if (to.local_path && !was.local_path && this.returning.has(entry.id)) {
      this.returning.set(entry.id, entry.written_hash)
    }
    if (this.rows.get(entry.id) === entry) this.placed(entry.id, was, entry)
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
  landing(path: string): Promise<void> | undefined {
    if (this.heldAt(path)) return undefined
    for (const [id, one] of this.doing) {
      const ends = this.ending.get(id)
      if (ends && 'to' in one && `${this.key(path)}${SEP}`.startsWith(`${this.key(one.to)}${SEP}`)) return ends
    }
    return undefined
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
    return this.placing([entry.id], async (act) => {
      if (entry.local_path !== from) return false
      const { mark = null } = entry
      this.put(entry, { local_path: '' })
      try {
        await act(entry.id, { t: 'remove', from }, run)
        return true
      } catch (error) {
        this.put(entry, { local_path: from, mark })
        throw error
      }
    })
  }
  carries(rows: readonly EntryRow[], from: string, to: string): void {
    const file = rows.some((one) => one.kind !== 'folder' && one.local_path === from)
    if (!file) this.went.push({ from: this.full(from), to: this.full(to) })
    for (const one of rows) this.put(one, { local_path: rerooted(one.local_path, from, to) })
    this.strays(from, to)
  }
  strays(from: string, to?: string): void {
    const { going } = this.keeping
    const under = (path: string) => this.key(`${path}/`).startsWith(this.key(`${from}/`))
    for (const path of [...this.emptied.keys()].filter(under))
      if (this.emptied.delete(path) && to !== undefined) this.emptied.set(rerooted(path, from, to), true)
    for (const [path, hash] of [...going].filter(([path]) => under(path)))
      if (going.delete(path) && to !== undefined) going.set(rerooted(path, from, to), hash)
  }
  drop(id: string): void {
    const had = this.rows.get(id)
    if (this.rows.delete(id)) this.placed(id, had, undefined)
  }
  private placed(id: string, was: EntryRow | undefined, now: EntryRow | undefined): void {
    if (!sameShown(was, now)) this.view = null
    const [from, to] = [was?.local_path ?? '', now?.local_path ?? '']
    if (from !== to) {
      this.unhold(id, from)
      this.hold(id, to)
      this.keeping.going.delete(to)
      this.moves += 1
      if (to) this.stands(id)
    }
    this.owe('entries', id, () => {
      const row = this.rows.get(id)
      return row && { ...row }
    })
  }
  get outbox(): readonly Outboxed[] {
    return this.waiting
  }
  ops(id?: string): Queued[] {
    const about = ({ record }: Outboxed) => id === undefined || (record.t === 'op' && record.op.id === id)
    return this.waiting.filter(about).flatMap(opIn)
  }
  makes(id: string, unsent = false): boolean {
    return this.ops(id).some(({ op, sent }) => madeBy(op) && !(unsent && sent))
  }
  unqueue(ones: Iterable<Outboxed>): void {
    const done = new Set(ones)
    for (const one of this.waiting) if (done.has(one)) this.owe('outbox', one.row.op_id)
    this.waiting = sentFirst(this.waiting.filter((one) => !done.has(one)))
    this.view = null
  }
  reword(one: Outboxed, record: Outgoing, op_id = one.row.op_id): void {
    const op = outgoingBytes(record)
    const { row } = one
    const same = row.op_id === op_id && sameBytes(row.op, op)
    Object.assign(one, { record, row: same ? row : { ...row, op_id, op } })
    if (same || !this.waiting.includes(one)) return
    this.view = null
    if (row.op_id !== op_id) this.owe('outbox', row.op_id)
    this.owe('outbox', op_id, () => one.row)
  }
  confirmed(): TreeState {
    const entries: TreeEntry[] = []
    for (const entry of this.entries.values()) {
      if (entry.seq === null) continue
      const [pos, meta] = [this.positions.get(entry.id), this.meta.get(entry.id)]
      entries.push({
        id: entry.id,
        kind: entry.kind as TreeEntry['kind'],
        parent: entry.parent,
        name: entry.name,
        deleted: entry.deleted,
        seq: entry.seq,
        docSeq: 0,
        ...(this.lastByMe(entry.id) ? { by: this.device } : {}),
        ...(pos === undefined ? {} : { pos }),
        ...(meta === undefined ? {} : { meta }),
      })
    }
    return treeState(entries, this.row.cursor)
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
    return this.seen().state
  }
  private seen(): View {
    if (this.view) return this.view
    const state = this.confirmed()
    for (const { op } of this.ops()) this.showing(state, op)
    return (this.view = { state })
  }
  private showing(state: TreeState, queued: Op) {
    const op = { ...queued }
    if (madeBy(op)) delete op.mergeable
    applyOp(state, op, { role: 'owner', device: this.device })
  }
  paths(): Map<string, string> {
    return this.placement().of
  }
  private placement(): Placement {
    const view = this.seen()
    if (view.paths) return view.paths
    const shown = view.state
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
    return (view.paths = { of: out, names })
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
  private pathed({ of: paths, names, keys }: Placement, shown: TreeState, id: string): boolean {
    const entry = shown.entries.get(id)
    if (!entry || entry.deleted || paths.has(id)) return false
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
    if (keys) this.keyed(keys, path, id)
    return true
  }
  placedNames(): Map<string, { folder: string; names: string[] }> {
    const view = this.seen()
    if (view.placed) return view.placed
    const shown = view.state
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
    return (view.placed = out)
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
  private unheldAt(path: string, fits: (entry: EntryRow) => boolean): EntryRow | null {
    const wanted = this.wantedAt(path).flatMap((id) => this.entries.get(id) ?? [])
    return wanted.find((entry) => !entry.local_path && fits(entry)) ?? null
  }
  private listedAt(path: string): EntryRow | null {
    if (!this.keepsFew) return null
    return this.unheldAt(path, ({ kind, seq }) => seq !== null && holdsDocument(kind))
  }
  awaitedAt(path: string): EntryRow | null {
    return this.unheldAt(path, ({ id, kind, seq }) => kind !== 'folder' && seq !== null && this.isLive(id))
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
  folderOver(path: string): EntryRow | null {
    for (let at = folderOf(path); at; at = folderOf(at)) {
      const folder = this.heldAt(at)
      if (folder?.kind === 'folder') return folder
    }
    return null
  }
  allHeldAt(path: string): EntryRow[] {
    return [...(this.holding.get(this.key(path)) ?? [])].flatMap((id) => this.entries.get(id) ?? [])
  }
  wantedAt(path: string): readonly string[] {
    const placement = this.placement()
    if (!placement.keys) {
      placement.keys = new Map()
      for (const [id, shown] of placement.of) this.keyed(placement.keys, shown, id)
    }
    return placement.keys.get(this.key(path)) ?? []
  }
  inside(folder: string): EntryRow[] {
    const ids = [...(this.within.get(this.key(folder)) ?? [])]
    return ids.flatMap((id) => this.entries.get(id) ?? []).filter((entry) => entry.local_path)
  }
  idsIn(path: string): string[] {
    const at = this.key(path)
    const paths = this.paths()
    const isIn = (one?: string | null) => !!one && `${this.key(one)}/`.startsWith(`${at}/`)
    return [...this.entries.values()]
      .filter(({ id, kind, local_path }) => kind !== 'folder' && (isIn(local_path) || isIn(paths.get(id))))
      .map(({ id }) => id)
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
  private keyed(keys: Map<string, string[]>, path: string, id: string): void {
    const key = this.keyOf(path)
    const ids = keys.get(key)
    if (ids) ids.push(id)
    else keys.set(key, [id])
  }
  folderAt(path: string): string | null | undefined {
    if (!path) return null
    const entry = this.heldAt(path)
    if (entry) return entry.kind === 'folder' && (!entry.deleted || this.isLive(entry.id)) ? entry.id : undefined
    return this.unheldAt(path, ({ id, kind }) => kind === 'folder' && this.isLive(id))?.id
  }
  leavesOut(path: string): boolean {
    const owned = (at: string) => this.isLive(this.heldAt(at)?.id ?? '') || this.wantedAt(at).length > 0
    if (isPad(this.id)) return !owned(path)
    const leaves = (is: (at: string) => boolean) => unownedNames(path, is).some(isForeignCopy)
    return leaves(() => false) && leaves(owned)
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
    if (!this.view) return
    const { state, paths } = this.view
    this.showing(state, op)
    const goesOn = paths && madeBy(op) && this.pathed(paths, state, op.id)
    this.view = goesOn ? { state, paths } : { state }
  }
  heardPos(id: string, pos: string | undefined) {
    if (pos === this.positions.get(id)) return
    if (pos === undefined) this.positions.delete(id)
    else this.positions.set(id, pos)
    this.reordered()
  }
  heardMeta(id: string, meta: ItemMeta | undefined) {
    if (sameMeta(this.meta.get(id), meta)) return
    if (meta === undefined) this.meta.delete(id)
    else this.meta.set(id, meta)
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
          this.guessed(one, true)
        }
      }
    } else if (op.t === 'meta') {
      this.heardMeta(op.id, patched(this.meta.get(op.id), op.meta))
    } else if ('parent' in result) {
      this.heardPos(op.id, positionAfter(op, this.positions.get(op.id), entry.parent, result.parent))
      this.put(entry, { parent: result.parent, name: result.name, deleted: false })
      this.unsure.delete(entry.id)
      const passed = new Set<string>()
      for (let at = result.parent; at !== null && !passed.has(at);) {
        passed.add(at)
        const folder = this.entries.get(at)
        if (!folder) break
        if (folder.seq !== null) this.guessed(folder, false)
        at = folder.parent
      }
    }
    this.put(entry, { seq: entry.seq ?? 0 })
  }
  private guessed(entry: EntryRow, deleted: boolean): void {
    if (entry.deleted === deleted) return
    this.put(entry, { deleted })
    if (!this.unsure.delete(entry.id)) this.unsure.add(entry.id)
  }
}
function positionAfter(op: Op, had: string | undefined, before: string | null, after: string | null) {
  if (op.t === 'place') return op.pos
  if ((op.t === 'move' || madeBy(op)) && op.pos !== undefined) return op.pos
  if (op.t === 'move' && before !== after) return undefined
  return had
}
