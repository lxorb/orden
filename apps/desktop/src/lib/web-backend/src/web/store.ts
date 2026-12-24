import {
  assetType,
  fromBase64,
  isCanvas,
  isMarkdownPath,
  isNative,
  isNumber,
  isPages,
  isRecord,
  isString,
  log,
  nameOf,
  parent,
  parsed,
  spaceOf,
  under,
  utf8Of,
} from '../../../platform/src/api'
import { type SpaceLook, unawaited } from '@orden/contracts'
import { asked, askedAll, heldDatabase, type Steps } from '../../../held-database/src/api'
import { PDF_SIDECAR } from '@orden/markdown/links'
import { assetGone, assetWritten, showAssets } from './asset-blobs'
import { carriedName } from './carry-database'
import { scans } from './scans'
import { allBelow, below } from './slices'

const NAME = 'orden'
export interface FileRow {
  path: string
  content: string
  modified: number
  created: number
}
export interface AssetRow {
  path: string
  type: string
  data: string
  modified: number
}
export type Row = FileRow | AssetRow
export type Held = { content: string } | { data: string }
export interface SnapshotRow {
  id?: number
  notePath: string
  content: string
  taken_at: number
  size: number
}
export interface StatRow {
  path: string
  modified: number
  created: number
  size?: number
  turn?: string
}
export type Learnt = Required<Omit<StatRow, 'created'>>
const database = heldDatabase(
  () => carriedName(NAME),
  2,
  (request) => {
    const db = request.result
    if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'path' })
    if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'path' })
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta')
    if (!db.objectStoreNames.contains('snapshots')) {
      const store = db.createObjectStore('snapshots', { keyPath: 'id', autoIncrement: true })
      store.createIndex('notePath', 'notePath')
    }
    if (!db.objectStoreNames.contains('stats')) {
      db.createObjectStore('stats', { keyPath: 'path' })
      fillStats(request.transaction)
    }
  },
)
function fillStats(change: IDBTransaction | null) {
  if (!change) return
  const stats = change.objectStore('stats')
  for (const name of KINDS) {
    const cursor = change.objectStore(name).openCursor()
    cursor.onsuccess = () => {
      const at = cursor.result
      if (!at) return
      stats.put(statOf(at.value as Row))
      at.continue()
    }
  }
}
function statOf(row: Row): StatRow {
  const { path, modified } = row
  if ('data' in row) return { path, modified, created: modified, size: row.data.length }
  return { path, modified, created: row.created, size: row.content.length }
}
export interface RowChange {
  written: string[]
  gone: string[]
}
const CHANNEL = 'orden:rows'
let channel: BroadcastChannel | null = null
function bus(): BroadcastChannel | null {
  if (typeof BroadcastChannel !== 'function') return null
  return (channel ??= new BroadcastChannel(CHANNEL))
}
function isRowChange(value: unknown): value is RowChange {
  if (!isRecord(value)) return false
  const { written, gone } = value
  return Array.isArray(written) && written.every(isString) && Array.isArray(gone) && gone.every(isString)
}
export function watchRows(heard: (change: RowChange) => unknown): void {
  const listening = bus()
  if (!listening) return
  listening.onmessage = (event: MessageEvent<unknown>) => {
    if (isRowChange(event.data)) heard(event.data)
  }
}
const onPage =
  !isNative &&
  typeof document !== 'undefined' &&
  typeof MutationObserver === 'function' &&
  typeof URL.createObjectURL === 'function'
async function bytesAt(path: string): Promise<Uint8Array | null> {
  const row = await database.within<AssetRow | undefined>('assets', 'readonly', (s) => s.get(path))
  try {
    return row ? fromBase64(row.data) : null
  } catch {
    return null
  }
}
async function shown({ written, gone }: RowChange): Promise<void> {
  for (const path of gone) if (!readsAsText(path)) await assetGone(path)
  for (const path of written) if (!readsAsText(path)) await assetWritten(path, () => bytesAt(path))
}
if (onPage) {
  showAssets(bytesAt)
  watchRows(shown)
}
export function readsAsText(path: string): boolean {
  return (
    isMarkdownPath(path) ||
    isCanvas(path) ||
    isPages(path) ||
    path.endsWith(PDF_SIDECAR) ||
    /\.(base|url|webloc|term|chat)$/i.test(path)
  )
}
const MARK = '\uFEFF'
export const unmarked = (words: string): string => (words.startsWith(MARK) ? words.slice(1) : words)
function wordsOf(base64: string): string | null {
  try {
    return utf8Of(fromBase64(base64))
  } catch {
    return null
  }
}
export function shaped(over: Held | undefined, content: string): string {
  if (!over || !('content' in over)) return content
  const crlf = over.content[over.content.indexOf('\n') - 1] === '\r'
  const body = crlf ? content.replace(/\r?\n/g, '\r\n') : content
  return over.content.startsWith(MARK) && !body.startsWith(MARK) ? MARK + body : body
}
export const stillAs = (row: Row | undefined, seen: Held): boolean =>
  !!row &&
  ('content' in seen ? 'content' in row && row.content === seen.content : 'data' in row && row.data === seen.data)
function asKept(path: string, held: Held): Held {
  const content = 'data' in held && readsAsText(path) ? wordsOf(held.data) : null
  return content === null ? held : { content }
}
function rowOf(path: string, file: FileRow | undefined, asset: AssetRow | undefined): Row | undefined {
  if (!asset || (file && !readsAsText(path))) return file
  const content = readsAsText(path) ? wordsOf(asset.data) : null
  if (content === null) return asset
  if (file && file.modified >= asset.modified) return file
  return { path, content, created: file?.created ?? asset.modified, modified: asset.modified }
}
export interface Trashed {
  id: string
  kind: string
  name: string
  from: string
  trashedAt: number
  apart?: boolean
  arrived?: boolean
  of?: string
}
function entryOf(value: unknown): Trashed[] {
  if (!isRecord(value)) return []
  const { id, kind, name, from, trashedAt, apart, arrived, of } = value
  if (!isString(id) || !isString(kind) || !isString(name) || !isString(from) || !isNumber(trashedAt)) return []
  const said = arrived === true ? { arrived } : {}
  const flags = { ...(apart === true ? { apart } : {}), ...said, ...(isString(of) ? { of } : {}) }
  return [{ id, kind, name, from, trashedAt, ...flags }]
}
function binOf(kept: string | undefined): Trashed[] {
  const all = parsed(kept ?? null)
  return Array.isArray(all) ? all.flatMap(entryOf) : []
}
export const TAKEN = 'something already lives there'
export const TRASH = '/.trash'
const BIN = 'trash'
const KINDS = ['files', 'assets'] as const
const rowAs = (path: string, held: Held, created: number, modified: number): Row =>
  'content' in held
    ? { path, content: held.content, created, modified }
    : { path, type: assetType(path), data: held.data, modified }
const LOAD = 4_000_000
function* loadsOf(stats: readonly StatRow[]): Generator<StatRow[]> {
  let load: StatRow[] = []
  let size = 0
  for (const stat of stats) {
    load.push(stat)
    size += stat.size ?? LOAD
    if (size < LOAD) continue
    yield load
    load = []
    size = 0
  }
  yield load
}
interface Times {
  modified?: number
  created?: number
}
const inside = (path: string) => IDBKeyRange.bound(`${path}/`, `${path}/\uffff`)
function* rowIn(files: IDBObjectStore, assets: IDBObjectStore, path: string): Steps<Row | undefined> {
  const file = (yield* asked(files.get(path))) as FileRow | undefined
  return rowOf(path, file, (yield* asked(assets.get(path))) as AssetRow | undefined)
}
function* heldIn(stats: IDBObjectStore, paths: string | readonly string[]): Steps<boolean> {
  const keys = [paths].flat().flatMap((path) => [stats.getKey(path), stats.getKey(inside(path))])
  return (yield* askedAll(keys)).some((key) => key !== undefined)
}
function rehomed(all: readonly Trashed[], from: string, to: string): Trashed[] {
  const gone = all.reduce(
    (last, one) => (one.kind === 'space' && one.from === from ? Math.max(last, one.trashedAt) : last),
    -Infinity,
  )
  return all.map((one) =>
    one.from.startsWith(`${from}/`) && one.trashedAt > gone
      ? { ...one, from: `${to}${one.from.slice(from.length)}` }
      : one,
  )
}
class Change {
  private readonly told = new Map<string, boolean>()
  readonly at = Date.now()
  ended: string | null = null
  private constructor(
    private readonly files: IDBObjectStore,
    private readonly assets: IDBObjectStore,
    private readonly stats: IDBObjectStore,
    private readonly meta: IDBObjectStore,
  ) {}
  static async over<T>(work: (change: Change) => Steps<T>): Promise<T> {
    let made: Change | undefined
    const answer = await database.within([...KINDS, 'stats', 'meta'], 'readwrite', function* (...stores) {
      made = new Change(...(stores as [IDBObjectStore, IDBObjectStore, IDBObjectStore, IDBObjectStore]))
      const done = yield* work(made)
      yield* made.keepSpaces()
      return done
    })
    unawaited(
      scans
        .forget([...(made?.told.keys() ?? [])])
        .catch((error: unknown) => log('warn', `store: what was read of changed notes stays: ${String(error)}`)),
    )
    await made?.tell().catch((error: unknown) => log('warn', `store: a change landed untold: ${String(error)}`))
    return answer
  }
  private news(): RowChange {
    const paths = (is: boolean) => [...this.told].filter(([, written]) => written === is).map(([path]) => path)
    return { written: paths(true), gone: paths(false) }
  }
  private *keepSpaces(): Steps<void> {
    const { gone } = this.news()
    for (const space of new Set(gone.filter((path) => parent(path) !== '/').map(spaceOf))) {
      if (space === this.ended || space === TRASH || (yield* this.stat(`${space}/${KEEP}`))) continue
      this.keep(space)
    }
  }
  private async tell() {
    if (!this.told.size) return
    const change = this.news()
    bus()?.postMessage(change)
    if (onPage) await shown(change)
  }
  holds(paths: string | readonly string[]): Steps<boolean> {
    return heldIn(this.stats, paths)
  }
  row(path: string): Steps<Row | undefined> {
    return rowIn(this.files, this.assets, path)
  }
  *stat(path: string): Steps<StatRow | undefined> {
    return (yield* asked(this.stats.get(path))) as StatRow | undefined
  }
  private put(row: Row, stat: StatRow = statOf(row), turn: string = crypto.randomUUID()) {
    const store = 'content' in row ? this.files : this.assets
    store.put(row)
    this.stats.put({ ...stat, turn })
    this.told.set(row.path, true)
  }
  *place(path: string, next: Held, was?: Held, made = this.at): Steps<void> {
    const held = 'content' in next ? { content: shaped(was, next.content) } : asKept(path, next)
    yield* this.drop([path])
    this.put(rowAs(path, held, made, this.at))
  }
  keep(folder: string) {
    this.put({ path: `${folder}/${KEEP}`, content: '', created: this.at, modified: this.at })
  }
  *drop(paths: readonly string[]): Steps<boolean> {
    let any = false
    const held = [this.files, this.assets].map((store) => ({ store, asking: paths.map((path) => store.getKey(path)) }))
    for (const { store, asking } of held) {
      for (const key of (yield* askedAll(asking)) as (string | undefined)[]) {
        if (key === undefined) continue
        any = true
        store.delete(key)
        this.stats.delete(key)
        this.told.set(key, false)
      }
    }
    return any
  }
  *under(path: string): Steps<StatRow[]> {
    const own = yield* this.stat(path)
    const below = (yield* asked(this.stats.getAll(inside(path)))) as StatRow[]
    return own ? [own, ...below] : below
  }
  *carry(stats: readonly StatRow[], to: (path: string) => string, times: Times = {}, copying = false): Steps<void> {
    for (const load of loadsOf(stats)) {
      const paths = load.map((stat) => stat.path)
      const asking = [this.files, this.assets].map((store) => paths.map((path) => store.get(path)))
      const files = (yield* askedAll(asking[0] ?? [])) as (FileRow | undefined)[]
      const assets = (yield* askedAll(asking[1] ?? [])) as (AssetRow | undefined)[]
      if (!copying) yield* this.drop(paths)
      for (const [at, stat] of load.entries()) {
        const row = rowOf(stat.path, files[at], assets[at])
        if (!row) continue
        const path = to(stat.path)
        const held = asKept(path, row)
        const modified = times.modified ?? row.modified
        const created = times.created ?? ('content' in row ? row.created : stat.created)
        const into = rowAs(path, held, created, modified)
        const same = held === row && times.modified === undefined && nameOf(path) === nameOf(stat.path)
        this.put(into, { ...statOf(into), created }, same ? stat.turn : undefined)
      }
    }
  }
  *carryAll(from: string, to: string, beside: readonly string[], copying = false): Steps<boolean> {
    if (to.startsWith(`${from}/`)) throw new Error(`${from} cannot go into itself`)
    if (yield* this.holds(to)) throw new Error(TAKEN)
    if (!copying) this.ended = from
    const times = copying ? { modified: this.at, created: this.at } : {}
    for (const rest of ['', ...beside]) {
      if (rest && (yield* this.holds(`${to}${rest}`))) continue
      const stats = yield* this.under(`${from}${rest}`)
      if (!rest && !stats.length) return false
      yield* this.carry(stats, (path) => `${to}${path.slice(from.length)}`, times, copying)
    }
    return true
  }
  *bin(): Steps<Trashed[]> {
    return binOf((yield* asked(this.meta.get(BIN))) as string | undefined)
  }
  *binned(change: (all: Trashed[]) => Trashed[]): Steps<void> {
    this.meta.put(JSON.stringify(change(yield* this.bin())), BIN)
  }
}
export type Item = Omit<Trashed, 'from'>
export interface Rows {
  at(path: string): Promise<Row | undefined>
  write(path: string, next: Held): Promise<void>
  swap(path: string, seen: Held | null, next: Held, folders?: boolean): Promise<boolean>
  drop(path: string, beside: readonly string[], seen?: Held): Promise<boolean>
  mkdir(path: string): Promise<boolean>
  stamp(path: string, modified: number, created?: number): Promise<void>
  move(from: string, to: string, beside: readonly string[]): Promise<boolean>
  copy(from: string, to: string, beside: readonly string[]): Promise<boolean>
  remove(path: string, empty?: boolean): Promise<boolean>
  holds(path: string): Promise<boolean>
  stats(root?: string): Promise<StatRow[]>
  learn(found: readonly Learnt[]): Promise<void>
  scans: Omit<typeof scans, 'forget'>
  words: {
    paths(root?: string): Promise<string[]>
    between(from: string, to: string): Promise<FileRow[]>
  }
  pictures(root?: string): Promise<string[]>
  trash: {
    take(path: string, item: Item, beside: readonly string[], seen?: Held): Promise<Trashed | null>
    words(path: string, content: string, item: Item): Promise<Trashed>
    list(): Promise<Trashed[]>
    restore(id: string, to: string): Promise<boolean>
    purge(id: string): Promise<void>
  }
}
const OWN: Rows = {
  at: (path) => database.within(KINDS, 'readonly', (files, assets) => rowIn(files, assets, path)),
  write: (path, next) =>
    Change.over(function* (change) {
      const was = 'content' in next ? yield* change.row(path) : undefined
      yield* change.place(path, next, was, (yield* change.stat(path))?.created)
    }),
  swap: (path, seen, next, folders = false) =>
    Change.over(function* (change) {
      const was = seen ? yield* change.row(path) : undefined
      if (seen ? !stillAs(was, seen) : yield* change.holds(path)) return false
      const folder = parent(path)
      if (!seen && folder !== '/' && !(yield* change.holds(folder))) {
        if (!folders) return false
        change.keep(folder)
      }
      yield* change.place(path, next, was, seen ? (yield* change.stat(path))?.created : undefined)
      return true
    }),
  drop: (path, beside, seen) =>
    Change.over(function* (change) {
      if (seen && !stillAs(yield* change.row(path), seen)) return false
      return yield* change.drop([path, ...beside.map((rest) => `${path}${rest}`)])
    }),
  mkdir: (path) =>
    Change.over(function* (change) {
      if (yield* change.stat(path)) throw new Error(`${path} is a file`)
      const there = yield* change.holds(path)
      if (!(yield* change.stat(`${path}/${KEEP}`))) change.keep(path)
      return !there
    }),
  stamp: (path, modified, created) =>
    Change.over(function* (change) {
      const stat = yield* change.stat(path)
      if (!stat) throw new Error(`no file at ${path}`)
      yield* change.carry([stat], () => path, { modified, ...(created === undefined ? {} : { created }) })
    }),
  move: (from, to, beside) =>
    Change.over(function* (change) {
      if (parent(from) === '/') yield* change.binned((all) => rehomed(all, from, to))
      return yield* change.carryAll(from, to, beside)
    }),
  copy: (from, to, beside) => Change.over((change) => change.carryAll(from, to, beside, true)),
  remove: (path, empty = false) =>
    Change.over(function* (change) {
      if (yield* change.stat(path)) {
        if (empty) return true
        throw new Error(`${path} is not a folder`)
      }
      const going = (yield* change.under(path)).map((one) => one.path)
      if (empty && going.some((one) => one !== `${path}/${KEEP}`)) return false
      change.ended = path
      yield* change.drop(going)
      return true
    }),
  holds: (path) => database.within('stats', 'readonly', (stats) => heldIn(stats, path)),
  stats: (root = '/') =>
    allBelow<StatRow>(root, (range, most) =>
      database.within<StatRow[]>('stats', 'readonly', (s) => s.getAll(range, most)),
    ),
  learn: (found) =>
    database.within('stats', 'readwrite', function* (listing) {
      for (const one of found) {
        const row = (yield* asked(listing.get(one.path))) as StatRow | undefined
        if (row?.modified !== one.modified) continue
        listing.put({ ...one, ...row })
      }
    }),
  scans,
  words: {
    paths: (root = '/') =>
      database.within('files', 'readonly', (s) => s.getAllKeys(below(root)) as IDBRequest<string[]>),
    between: async (from, to) =>
      (await database.within<FileRow[]>('files', 'readonly', (s) => s.getAll(IDBKeyRange.bound(from, to)))).map(
        (row) => ({
          ...row,
          content: unmarked(row.content),
        }),
      ),
  },
  pictures: (root = '/') =>
    database.within('assets', 'readonly', (s) => s.getAllKeys(below(root)) as IDBRequest<string[]>),
  trash: {
    take: (path, item, beside, seen) =>
      Change.over(function* (change) {
        if (seen && !stillAs(yield* change.row(path), seen)) return null
        if (!(yield* change.carryAll(path, `${TRASH}/${item.id}/${item.name}`, beside))) return null
        const entry = { ...item, from: path }
        yield* change.binned((all) => [...all, entry])
        return entry
      }),
    words: (path, content, item) =>
      Change.over(function* (change) {
        yield* change.place(`${TRASH}/${item.id}/${item.name}`, { content })
        const entry = { ...item, from: path }
        yield* change.binned((all) => [...all, entry])
        return entry
      }),
    list: () =>
      database.within(['meta', 'stats'], 'readonly', function* (kept, stats) {
        const all = binOf((yield* asked(kept.get(BIN))) as string | undefined)
        const held = yield* askedAll(all.map((one) => stats.getKey(inside(`${TRASH}/${one.id}`))))
        return all.filter((_, at) => held[at] !== undefined)
      }),
    restore: (id, to) =>
      Change.over(function* (change) {
        const item = (yield* change.bin()).find((one) => one.id === id)
        if (!item) return false
        const held = yield* change.under(`${TRASH}/${id}`)
        const back = (path: string) => `${to}${path.slice(`${TRASH}/${id}/${item.name}`.length)}`
        if (yield* change.holds(held.map(({ path }) => back(path)))) throw new Error(TAKEN)
        yield* change.carry(held, back)
        yield* change.binned((all) => all.filter((one) => one.id !== id))
        return held.length > 0
      }),
    purge: async (id) => {
      await Change.over(function* (change) {
        yield* change.drop((yield* change.under(`${TRASH}/${id}`)).map((one) => one.path))
      })
      await Change.over((change) => change.binned((all) => all.filter((one) => one.id !== id))).catch(
        (error: unknown) => log('warn', `store: the list of what was deleted stays as it was: ${String(error)}`),
      )
    },
  },
}
const lookOf = (rows: readonly StatRow[]): SpaceLook => rows.map(({ path, turn }) => [path, turn])
function* deletedFrom(change: Change, space: string): Steps<Map<string, StatRow[]>> {
  const out = new Map<string, StatRow[]>()
  for (const { id, from, of } of yield* change.bin()) {
    if (of === undefined && (from === space || under(space, from))) out.set(id, yield* change.under(`${TRASH}/${id}`))
  }
  return out
}
export const lookAt = (space: string): Promise<SpaceLook> =>
  Change.over(function* (change) {
    const rows = yield* change.under(space)
    return lookOf([...rows, ...[...(yield* deletedFrom(change, space)).values()].flat()])
  })
export const dropSeen = (space: string, look: SpaceLook, of: string): Promise<boolean> =>
  Change.over(function* (change) {
    const seen = new Set(look.map((one) => JSON.stringify(one)))
    const isSeen = (rows: readonly StatRow[]) => lookOf(rows).every((one) => seen.has(JSON.stringify(one)))
    const going = yield* change.under(space)
    if (!isSeen(going)) return false
    const deleted = yield* deletedFrom(change, space)
    const gone = new Set([...deleted].filter(([, rows]) => isSeen(rows)).map(([id]) => id))
    for (const id of gone) going.push(...(deleted.get(id) ?? []))
    change.ended = space
    yield* change.drop(going.map((one) => one.path))
    yield* change.binned((all) =>
      all.filter((one) => !gone.has(one.id)).map((one) => (deleted.has(one.id) ? { ...one, of } : one)),
    )
    return true
  })
const mounts = new Map<string, Rows>()
export function mountRows(root: string, rows: Rows): () => void {
  mounts.set(root, rows)
  return () => {
    if (mounts.get(root) === rows) mounts.delete(root)
  }
}
export function rowsAt(path: string): Rows {
  for (const [root, rows] of mounts) if (path === root || path.startsWith(`${root}/`)) return rows
  if (isNative) throw new Error(`${path} is in no space kept here`)
  return OWN
}
export const everyRows = (): Rows[] => [...(isNative ? [] : [OWN]), ...mounts.values()]
export const meta = {
  get: (key: string) => database.within<string | undefined>('meta', 'readonly', (s) => s.get(key)),
  put: (key: string, value: string) => database.within<IDBValidKey>('meta', 'readwrite', (s) => s.put(value, key)),
  remove: (key: string) => database.within<undefined>('meta', 'readwrite', (s) => s.delete(key)),
  keys: () => database.within<IDBValidKey[]>('meta', 'readonly', (s) => s.getAllKeys()),
  change: (key: string, change: (was: string | undefined) => string, along: Record<string, string | null> = {}) =>
    database.within('meta', 'readwrite', function* (store) {
      store.put(change((yield* asked(store.get(key))) as string | undefined), key)
      for (const [name, value] of Object.entries(along)) {
        if (value === null) store.delete(name)
        else store.put(value, name)
      }
    }),
}
export const snapshots = {
  add: ({ notePath, content, taken_at, size }: SnapshotRow, most: number) =>
    database.within('snapshots', 'readwrite', function* (store) {
      const newest = yield* asked(store.index('notePath').openCursor(IDBKeyRange.only(notePath), 'prev'))
      const last = newest?.value as SnapshotRow | undefined
      if (last?.content === content) return
      const after = last ? last.taken_at + 1 : 0
      yield* asked(store.put({ notePath, content, taken_at: Math.max(taken_at, after), size }))
      const ids = yield* asked(store.index('notePath').getAllKeys(notePath))
      for (const id of ids.slice(0, Math.max(0, ids.length - most))) store.delete(id)
    }),
  get: (id: number) => database.within<SnapshotRow | undefined>('snapshots', 'readonly', (s) => s.get(id)),
  forNote: (notePath: string) =>
    database.within<SnapshotRow[]>('snapshots', 'readonly', (s) => s.index('notePath').getAll(notePath)),
  rehome: (from: string, to: string) =>
    database.within('snapshots', 'readwrite', function* (store) {
      const index = store.index('notePath')
      const ids = [...(yield* asked(index.getAllKeys(from))), ...(yield* asked(index.getAllKeys(inside(from))))]
      const moved = new Set<string>()
      for (const id of ids) {
        const row = (yield* asked(store.get(id))) as SnapshotRow
        moved.add(row.notePath)
        store.put({ ...row, notePath: `${to}${row.notePath.slice(from.length)}` })
      }
      return moved.size
    }),
  prune: (stale: (histories: number[][]) => number[][]) =>
    database.within('snapshots', 'readwrite', function* (store) {
      const histories = new Map<string, SnapshotRow[]>()
      for (const row of (yield* asked(store.getAll())) as SnapshotRow[]) {
        const all = histories.get(row.notePath)
        if (all) all.push(row)
        else histories.set(row.notePath, [row])
      }
      const all = [...histories.values()]
      const going = stale(all.map((rows) => rows.map((row) => row.taken_at)))
      const old = all.flatMap((rows, at) => rows.filter((row) => going[at]?.includes(row.taken_at)))
      for (const { id } of old) if (id !== undefined) store.delete(id)
      return old.length
    }),
}
export const KEEP = '.keep'
