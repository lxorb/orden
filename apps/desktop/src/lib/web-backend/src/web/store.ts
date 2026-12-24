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
import { PDF_SIDECAR } from '@orden/markdown/links'
import { assetGone, assetWritten, showAssets } from './asset-blobs'
import { carriedName } from './carry-database'
import { scans } from './scans'
import { allBelow, below } from './slices'

const NAME = 'orden'
const VERSION = 2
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
let open: Promise<IDBDatabase> | null = null
let named: Promise<string> | null = null
function database(): Promise<IDBDatabase> {
  if (open) return open
  named ??= carriedName(NAME)
  const opening: Promise<IDBDatabase> = named.then((name) => opened(opening, name))
  open = opening
  return opening
}
function opened(opening: Promise<IDBDatabase>, name: string): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, VERSION)
    request.onupgradeneeded = () => {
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
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        lost(opening)
      }
      db.onclose = () => lost(opening)
      resolve(db)
    }
    request.onerror = () => {
      lost(opening)
      reject(request.error ?? new Error('could not open the database'))
    }
  })
}
function lost(was: Promise<IDBDatabase>) {
  if (open === was) open = null
}
async function begun(stores: readonly string[], mode: IDBTransactionMode): Promise<IDBTransaction> {
  const opening = database()
  const db = await opening
  const durability = mode === 'readwrite' && stores.includes('files') ? 'strict' : 'default'
  try {
    return db.transaction([...stores], mode, { durability })
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error
    lost(opening)
    return (await database()).transaction([...stores], mode, { durability })
  }
}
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
function asked<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((done, failed) => {
    request.onsuccess = () => done(request.result)
    request.onerror = () => failed(request.error ?? new Error('the store did not answer'))
  })
}
async function within<T>(
  stores: readonly string[],
  mode: IDBTransactionMode,
  work: (transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  const transaction = await begun(stores, mode)
  const over = new Promise<void>((done, failed) => {
    transaction.oncomplete = () => done()
    transaction.onabort = () => failed(transaction.error ?? new Error(`${stores.join(' and ')} was rolled back`))
  })
  let answer: T
  try {
    answer = await work(transaction)
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) transaction.abort()
    await over.catch(() => undefined)
    throw transaction.error ?? error
  }
  await over
  return answer
}
const run = <T>(store: string, mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest): Promise<T> =>
  within([store], mode, (change) => asked(ask(change.objectStore(store)) as IDBRequest<T>))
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
  const row = await run<AssetRow | undefined>('assets', 'readonly', (s) => s.get(path))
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
}
function entryOf(value: unknown): Trashed[] {
  if (!isRecord(value)) return []
  const { id, kind, name, from, trashedAt, apart, arrived } = value
  if (!isString(id) || !isString(kind) || !isString(name) || !isString(from) || !isNumber(trashedAt)) return []
  const flags = { ...(apart === true ? { apart } : {}), ...(arrived === true ? { arrived } : {}) }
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
type Kind = (typeof KINDS)[number]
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
async function rowIn(transaction: IDBTransaction, path: string): Promise<Row | undefined> {
  const file = (await asked(transaction.objectStore('files').get(path))) as FileRow | undefined
  return rowOf(path, file, (await asked(transaction.objectStore('assets').get(path))) as AssetRow | undefined)
}
async function heldIn(transaction: IDBTransaction, path: string): Promise<boolean> {
  const listing = transaction.objectStore('stats')
  return ((await asked(listing.getKey(path))) ?? (await asked(listing.getKey(inside(path))))) !== undefined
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
  private constructor(private readonly transaction: IDBTransaction) {}
  static async over<T>(work: (change: Change) => Promise<T>): Promise<T> {
    let made: Change | undefined
    const answer = await within([...KINDS, 'stats', 'meta'], 'readwrite', async (transaction) => {
      made = new Change(transaction)
      const done = await work(made)
      await made.keepSpaces()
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
  private async keepSpaces() {
    const { gone } = this.news()
    for (const space of new Set(gone.filter((path) => parent(path) !== '/').map(spaceOf))) {
      if (space === this.ended || space === TRASH || (await this.stat(`${space}/${KEEP}`))) continue
      this.keep(space)
    }
  }
  private async tell() {
    if (!this.told.size) return
    const change = this.news()
    bus()?.postMessage(change)
    if (onPage) await shown(change)
  }
  private store(name: Kind | 'stats' | 'meta'): IDBObjectStore {
    return this.transaction.objectStore(name)
  }
  holds(path: string): Promise<boolean> {
    return heldIn(this.transaction, path)
  }
  row(path: string): Promise<Row | undefined> {
    return rowIn(this.transaction, path)
  }
  async stat(path: string): Promise<StatRow | undefined> {
    return (await asked(this.store('stats').get(path))) as StatRow | undefined
  }
  private put(row: Row, stat: StatRow = statOf(row), turn: string = crypto.randomUUID()) {
    this.store('content' in row ? 'files' : 'assets').put(row)
    this.store('stats').put({ ...stat, turn })
    this.told.set(row.path, true)
  }
  async place(path: string, next: Held, was?: Held, made = this.at) {
    const held = 'content' in next ? { content: shaped(was, next.content) } : asKept(path, next)
    await this.drop([path])
    this.put(rowAs(path, held, made, this.at))
  }
  keep(folder: string) {
    this.put({ path: `${folder}/${KEEP}`, content: '', created: this.at, modified: this.at })
  }
  async drop(paths: readonly string[]): Promise<boolean> {
    const held = await Promise.all(
      KINDS.flatMap((kind) => paths.map(async (path) => ({ kind, key: await asked(this.store(kind).getKey(path)) }))),
    )
    const going = held.filter(({ key }) => key !== undefined) as { kind: Kind; key: string }[]
    for (const { kind, key } of going) {
      this.store(kind).delete(key)
      this.store('stats').delete(key)
      this.told.set(key, false)
    }
    return going.length > 0
  }
  async under(path: string): Promise<StatRow[]> {
    const own = await this.stat(path)
    const below = (await asked(this.store('stats').getAll(inside(path)))) as StatRow[]
    return own ? [own, ...below] : below
  }
  async carry(stats: readonly StatRow[], to: (path: string) => string, times: Times = {}, copying = false) {
    for (const load of loadsOf(stats)) {
      await Promise.all(load.map((stat) => this.carryOne(stat, to(stat.path), times, copying)))
    }
  }
  private async carryOne(stat: StatRow, path: string, times: Times, copying: boolean) {
    const row = await rowIn(this.transaction, stat.path)
    if (!copying) await this.drop([stat.path])
    if (!row) return
    const held = asKept(path, row)
    const modified = times.modified ?? row.modified
    const created = times.created ?? ('content' in row ? row.created : stat.created)
    const into = rowAs(path, held, created, modified)
    const same = held === row && times.modified === undefined && nameOf(path) === nameOf(stat.path)
    this.put(into, { ...statOf(into), created }, same ? stat.turn : undefined)
  }
  async carryAll(from: string, to: string, beside: readonly string[], copying = false): Promise<boolean> {
    if (to.startsWith(`${from}/`)) throw new Error(`${from} cannot go into itself`)
    if (await this.holds(to)) throw new Error(TAKEN)
    if (!copying) this.ended = from
    const times = copying ? { modified: this.at, created: this.at } : {}
    for (const rest of ['', ...beside]) {
      if (rest && (await this.holds(`${to}${rest}`))) continue
      const stats = await this.under(`${from}${rest}`)
      if (!rest && !stats.length) return false
      await this.carry(stats, (path) => `${to}${path.slice(from.length)}`, times, copying)
    }
    return true
  }
  async bin(): Promise<Trashed[]> {
    return binOf((await asked(this.store('meta').get(BIN))) as string | undefined)
  }
  async binned(change: (all: Trashed[]) => Trashed[]) {
    this.store('meta').put(JSON.stringify(change(await this.bin())), BIN)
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
  at: (path) => within(KINDS, 'readonly', (transaction) => rowIn(transaction, path)),
  write: (path, next) =>
    Change.over(async (change) => {
      const was = 'content' in next ? await change.row(path) : undefined
      await change.place(path, next, was, (await change.stat(path))?.created)
    }),
  swap: (path, seen, next, folders = false) =>
    Change.over(async (change) => {
      const was = seen ? await change.row(path) : undefined
      if (seen ? !stillAs(was, seen) : await change.holds(path)) return false
      const folder = parent(path)
      if (!seen && folder !== '/' && !(await change.holds(folder))) {
        if (!folders) return false
        change.keep(folder)
      }
      await change.place(path, next, was, seen ? (await change.stat(path))?.created : undefined)
      return true
    }),
  drop: (path, beside, seen) =>
    Change.over(async (change) => {
      if (seen && !stillAs(await change.row(path), seen)) return false
      return change.drop([path, ...beside.map((rest) => `${path}${rest}`)])
    }),
  mkdir: (path) =>
    Change.over(async (change) => {
      if (await change.stat(path)) throw new Error(`${path} is a file`)
      const there = await change.holds(path)
      if (!(await change.stat(`${path}/${KEEP}`))) change.keep(path)
      return !there
    }),
  stamp: (path, modified, created) =>
    Change.over(async (change) => {
      const stat = await change.stat(path)
      if (!stat) throw new Error(`no file at ${path}`)
      await change.carry([stat], () => path, { modified, ...(created === undefined ? {} : { created }) })
    }),
  move: (from, to, beside) =>
    Change.over(async (change) => {
      if (parent(from) === '/') await change.binned((all) => rehomed(all, from, to))
      return change.carryAll(from, to, beside)
    }),
  copy: (from, to, beside) => Change.over((change) => change.carryAll(from, to, beside, true)),
  remove: (path, empty = false) =>
    Change.over(async (change) => {
      if (await change.stat(path)) {
        if (empty) return true
        throw new Error(`${path} is not a folder`)
      }
      const going = (await change.under(path)).map((one) => one.path)
      if (empty && going.some((one) => one !== `${path}/${KEEP}`)) return false
      change.ended = path
      await change.drop(going)
      return true
    }),
  holds: (path) => within(['stats'], 'readonly', (transaction) => heldIn(transaction, path)),
  stats: (root = '/') =>
    allBelow<StatRow>(root, (range, most) => run('stats', 'readonly', (s) => s.getAll(range, most))),
  learn: (found) =>
    within(['stats'], 'readwrite', async (change) => {
      const listing = change.objectStore('stats')
      for (const one of found) {
        const row = (await asked(listing.get(one.path))) as StatRow | undefined
        if (row?.modified !== one.modified) continue
        listing.put({ ...one, ...row })
      }
    }),
  scans,
  words: {
    paths: (root = '/') => run<string[]>('files', 'readonly', (s) => s.getAllKeys(below(root))),
    between: async (from, to) =>
      (await run<FileRow[]>('files', 'readonly', (s) => s.getAll(IDBKeyRange.bound(from, to)))).map((row) => ({
        ...row,
        content: unmarked(row.content),
      })),
  },
  pictures: (root = '/') => run<string[]>('assets', 'readonly', (s) => s.getAllKeys(below(root))),
  trash: {
    take: (path, item, beside, seen) =>
      Change.over(async (change) => {
        if (seen && !stillAs(await change.row(path), seen)) return null
        if (!(await change.carryAll(path, `${TRASH}/${item.id}/${item.name}`, beside))) return null
        const entry = { ...item, from: path }
        await change.binned((all) => [...all, entry])
        return entry
      }),
    words: (path, content, item) =>
      Change.over(async (change) => {
        await change.place(`${TRASH}/${item.id}/${item.name}`, { content })
        const entry = { ...item, from: path }
        await change.binned((all) => [...all, entry])
        return entry
      }),
    list: () =>
      within(['meta', 'stats'], 'readonly', async (transaction) => {
        const all = binOf((await asked(transaction.objectStore('meta').get(BIN))) as string | undefined)
        const held = await Promise.all(all.map((one) => heldIn(transaction, `${TRASH}/${one.id}`)))
        return all.filter((_, at) => held[at])
      }),
    restore: (id, to) =>
      Change.over(async (change) => {
        const item = (await change.bin()).find((one) => one.id === id)
        if (!item) return false
        const held = await change.under(`${TRASH}/${id}`)
        const back = (path: string) => `${to}${path.slice(`${TRASH}/${id}/${item.name}`.length)}`
        const taken = await Promise.all(held.map(({ path }) => change.holds(back(path))))
        if (taken.includes(true)) throw new Error(TAKEN)
        await change.carry(held, back)
        await change.binned((all) => all.filter((one) => one.id !== id))
        return held.length > 0
      }),
    purge: async (id) => {
      await Change.over(async (change) => change.drop((await change.under(`${TRASH}/${id}`)).map((one) => one.path)))
      await Change.over((change) => change.binned((all) => all.filter((one) => one.id !== id))).catch(
        (error: unknown) => log('warn', `store: the list of what was deleted stays as it was: ${String(error)}`),
      )
    },
  },
}
const lookOf = (stats: readonly StatRow[]): SpaceLook => stats.map(({ path, turn }) => [path, turn])
export const lookAt = (space: string): Promise<SpaceLook> =>
  Change.over(async (change) => lookOf(await change.under(space)))
export const dropUnchanged = (space: string, look: SpaceLook): Promise<boolean> =>
  Change.over(async (change) => {
    const going = await change.under(space)
    if (JSON.stringify(lookOf(going)) !== JSON.stringify(look)) return false
    const inside = ({ from }: Trashed) => from === space || under(space, from)
    const deleted = (await change.bin()).filter(inside)
    for (const { id } of deleted) going.push(...(await change.under(`${TRASH}/${id}`)))
    change.ended = space
    await change.drop(going.map((one) => one.path))
    await change.binned((all) => all.filter((one) => !inside(one)))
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
  get: (key: string) => run<string | undefined>('meta', 'readonly', (s) => s.get(key)),
  put: (key: string, value: string) => run<IDBValidKey>('meta', 'readwrite', (s) => s.put(value, key)),
  remove: (key: string) => run<undefined>('meta', 'readwrite', (s) => s.delete(key)),
  keys: () => run<IDBValidKey[]>('meta', 'readonly', (s) => s.getAllKeys()),
  change: (key: string, change: (was: string | undefined) => string, along: Record<string, string | null> = {}) =>
    within(['meta'], 'readwrite', async (transaction) => {
      const store = transaction.objectStore('meta')
      store.put(change((await asked(store.get(key))) as string | undefined), key)
      for (const [name, value] of Object.entries(along)) {
        if (value === null) store.delete(name)
        else store.put(value, name)
      }
    }),
}
export const snapshots = {
  add: ({ notePath, content, taken_at, size }: SnapshotRow, most: number) =>
    within(['snapshots'], 'readwrite', async (transaction) => {
      const store = transaction.objectStore('snapshots')
      const newest = await asked(store.index('notePath').openCursor(IDBKeyRange.only(notePath), 'prev'))
      const last = newest?.value as SnapshotRow | undefined
      if (last?.content === content) return
      const after = last ? last.taken_at + 1 : 0
      await asked(store.put({ notePath, content, taken_at: Math.max(taken_at, after), size }))
      const ids = await asked(store.index('notePath').getAllKeys(notePath))
      for (const id of ids.slice(0, Math.max(0, ids.length - most))) store.delete(id)
    }),
  get: (id: number) => run<SnapshotRow | undefined>('snapshots', 'readonly', (s) => s.get(id)),
  forNote: (notePath: string) =>
    run<SnapshotRow[]>('snapshots', 'readonly', (s) => s.index('notePath').getAll(notePath)),
  rehome: (from: string, to: string) =>
    within(['snapshots'], 'readwrite', async (transaction) => {
      const store = transaction.objectStore('snapshots')
      const index = store.index('notePath')
      const ids = [...(await asked(index.getAllKeys(from))), ...(await asked(index.getAllKeys(inside(from))))]
      const moved = new Set<string>()
      for (const id of ids) {
        const row = (await asked(store.get(id))) as SnapshotRow
        moved.add(row.notePath)
        store.put({ ...row, notePath: `${to}${row.notePath.slice(from.length)}` })
      }
      return moved.size
    }),
  prune: (stale: (histories: number[][]) => number[][]) =>
    within(['snapshots'], 'readwrite', async (transaction) => {
      const store = transaction.objectStore('snapshots')
      const histories = new Map<string, SnapshotRow[]>()
      for (const row of (await asked(store.getAll())) as SnapshotRow[]) {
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
