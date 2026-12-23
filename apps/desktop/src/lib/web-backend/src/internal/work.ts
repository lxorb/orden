import { diskPath, ordenPath } from '@orden/markdown/disk-names'
import { copyName } from '@orden/markdown/note-name'
import { numbered } from '@orden/markdown/paths'
import type { Read } from '@orden/contracts'
import {
  afterQuiet,
  heldForLife,
  ifFree,
  locksHere,
  locksWork,
  log,
  joinPath,
  lookThrough,
  readDisk,
  sha256,
  tooMany,
} from '../../../platform/src/api'
import { writing } from '../../../parting/src/api'
import {
  invoke as crate,
  type Listed,
  scanWorking,
  type SpaceNews,
  unwatchWorking,
  watchWorking,
} from '../../../crate/src/api'
import type { InternalChange, InternalFolder } from './folder'
import { type Mounted, mountOf, mounts } from './roots'

export const WORK = '.work'
export const WORK_KEPT = '.work.json'
const SAVE_AFTER = 1000
export interface Was {
  size: number
  mtime: number
  modified: number
  hash?: string
  dir?: true
}
export type Seen = Record<string, Was>
export interface Stamp {
  size: number
  mtime: number
}
export interface WorkDisk {
  readonly root: string
  list(): Promise<Listed[]>
  read(rel: string): Promise<Uint8Array | null>
  write(rel: string, bytes: Uint8Array): Promise<Stamp | null>
  stamp(rel: string): Promise<Stamp | null>
  isDir(rel: string): Promise<boolean>
  rootThere(): Promise<boolean>
  maybeThere(rel: string): Promise<boolean>
  mkdir(rel: string): Promise<void>
  remove(rel: string, dir: boolean): Promise<void>
  rename(from: string, to: string): Promise<Stamp | null>
  watch(heard: (news: SpaceNews) => void): Promise<() => void>
  loadSeen(): Promise<Read>
  saveSeen(text: string): Promise<void>
}
const JUNK = /^(~\$|thumbs\.db$|desktop\.ini$|Icon\r$)/i
export function carried(rel: string): boolean {
  if (rel === '.Inbox.md') return true
  return rel.split('/').every((part) => !!part && !part.startsWith('.') && !JUNK.test(part))
}
const spelled = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')
function relOf(root: string, path: string): string | null {
  const base = spelled(root)
  const at = spelled(path)
  if (at === base) return ''
  return at.startsWith(`${base}/`) ? at.slice(base.length + 1) : null
}
const encoder = new TextEncoder()
function same(one: Uint8Array | null, other: Uint8Array | null): boolean {
  if (one?.byteLength !== other?.byteLength || !one || !other) return one === other
  for (let at = 0; at < one.byteLength; at += 1) if (one[at] !== other[at]) return false
  return true
}
const sameStamp = (one: Stamp | null, other: Stamp | null) =>
  one === other || (!!one && !!other && one.size === other.size && one.mtime === other.mtime)
function once<T>(read: () => Promise<T>): () => Promise<T> {
  let got: Promise<T> | undefined
  return () => (got ??= read())
}
function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
function baseOf(read: Read): Seen {
  if (read.kind === 'gone' || (read.kind === 'text' && !read.text.trim())) return {}
  const value = read.kind === 'text' ? parsed(read.text) : null
  if (typeof value !== 'object' || value === null) {
    log(
      'warn',
      `work: the kept record will not ${read.kind === 'unread' ? 'read' : 'parse'}, so this pass merges without it`,
    )
    return {}
  }
  const out: Seen = {}
  for (const [rel, was] of Object.entries(value as Record<string, unknown>)) {
    if (typeof was !== 'object' || was === null) continue
    const one = was as Record<string, unknown>
    if (typeof one.size !== 'number' || typeof one.mtime !== 'number') continue
    if (typeof one.modified !== 'number') continue
    out[rel] = {
      size: one.size,
      mtime: one.mtime,
      modified: one.modified,
      ...(typeof one.hash === 'string' ? { hash: one.hash } : {}),
      ...(one.dir === true ? { dir: true } : {}),
    }
  }
  return out
}
function parentsOf(rel: string): string[] {
  const out: string[] = []
  for (let at = rel.lastIndexOf('/'); at > 0; at = rel.lastIndexOf('/', at - 1)) {
    out.push(rel.slice(0, at))
  }
  return out
}
export class Mirror {
  private seen: Seen = {}
  private turn: Promise<unknown> = Promise.resolve()
  private readonly saving = afterQuiet(() => writing(this.save()), SAVE_AFTER)
  private stops: (() => void)[] = []
  private stopped = false
  private unknown: { all: boolean; rels: Set<string> } | null = null
  private told = new Set<string>()
  constructor(
    private readonly folder: InternalFolder,
    private readonly disk: WorkDisk,
  ) {}
  private queue<T>(run: () => Promise<T>): Promise<T> {
    const mine = this.turn.then(run, run)
    this.turn = mine.catch((error: unknown) => {
      log('warn', `working folder ${this.disk.root}: ${String(error)}`)
    })
    return mine
  }
  async start(): Promise<void> {
    const there = await this.disk.rootThere()
    if (!there) await this.disk.mkdir('')
    this.seen = baseOf(there ? await this.disk.loadSeen() : { kind: 'gone' })
    this.stops.push(
      this.folder.readable((now) => {
        if (now.kind === 'open') void this.queue(() => this.settle(null))
      }),
    )
    this.stops.push(
      this.folder.heard((changes) => {
        void this.queue(() => this.fromStore(changes))
      }),
    )
    const unwatch = await this.disk.watch((news) => {
      if (news.back) this.unknown = { all: true, rels: this.unknown?.rels ?? new Set() }
      void this.queue(() => this.fromWork(news))
    })
    if (this.halted()) {
      unwatch()
      return
    }
    this.stops.push(unwatch)
    await this.queue(() => this.settle(null)).catch(() => undefined)
  }
  async stop(): Promise<void> {
    this.stopped = true
    for (const stop of this.stops.splice(0)) stop()
    await this.turn
    await this.save()
  }
  private halted(): boolean {
    return this.stopped
  }
  settled(): Promise<void> {
    return this.turn.then(() => undefined)
  }
  private keep() {
    this.saving()
  }
  private async save() {
    this.saving.cancel()
    await this.disk.saveSeen(JSON.stringify(this.seen)).catch(() => undefined)
  }
  private storeBytes(rel: string): Promise<Uint8Array | null> {
    return this.folder.read(rel).catch(() => null)
  }
  private failed(rel: string) {
    return (error: unknown) => this.warn(`${rel} was left as it is: ${String(error)}`)
  }
  private intoStore(rel: string, bytes: Uint8Array, was: number | null) {
    return this.folder.write(rel, bytes, was)
  }
  private warn(said: string) {
    if (!this.told.has(said)) log('warn', `working folder ${this.disk.root}: ${said}`)
    this.told.add(said)
  }
  private async noted(rel: string, read: Promise<Uint8Array | null>) {
    const bytes = await read
    if (!bytes) this.warn(`${rel} could not be read`)
    return bytes
  }
  private async still(rel: string, work: Stamp | null, modified: number | null) {
    return sameStamp(await this.disk.stamp(rel), work) && (this.folder.atNow(rel)?.modified ?? null) === modified
  }
  private record(rel: string, stamp: Stamp, modified: number, hash: string) {
    this.seen[rel] = { ...stamp, modified, hash }
    this.keep()
  }
  private forget(rel: string) {
    Reflect.deleteProperty(this.seen, rel)
    this.keep()
  }
  private recordDir(rel: string) {
    const entry = this.folder.atNow(rel)
    if (entry) this.seen[rel] = { size: 0, mtime: 0, modified: entry.modified, dir: true }
    else Reflect.deleteProperty(this.seen, rel)
    this.keep()
  }
  private async unchanged(was: Was | undefined, stamped: boolean, bytes: () => Promise<Uint8Array | null>) {
    if (!was) return false
    if (stamped) return true
    const now = was.hash ? await bytes() : null
    return !!now && (await sha256(now)) === was.hash
  }
  private async settle(only: ReadonlySet<string> | null, aligned = false): Promise<void> {
    const held = this.unknown
    const store = new Map<string, { dir: boolean; modified: number }>()
    for (const { path, entry } of await this.folder.list()) {
      if (carried(path) && (!only || only.has(path))) {
        store.set(path, { dir: !entry.key, modified: entry.modified })
      }
    }
    const work = new Map<string, Listed>()
    const unread: string[] = []
    for (const one of only ? await this.stamped(only) : await this.disk.list()) {
      const rel = relOf(this.disk.root, one.path)
      if (!rel || !carried(rel)) continue
      if (one.unlisted) unread.push(rel)
      if (one.dir || !one.unlisted) work.set(rel, one)
    }
    if (!(await this.disk.rootThere())) throw new Error(`${this.disk.root} is gone`)
    if (!aligned && (await this.align(work))) return this.settle(only, true)
    const now = this.unknown
    for (const rel of work.keys()) now?.rels.delete(rel)
    const unknown = (rel: string) =>
      !work.has(rel) &&
      (!!now?.all || !!now?.rels.has(rel) || unread.some((one) => rel === one || rel.startsWith(`${one}/`)))
    if (now && !only) {
      for (const rel of [...store.keys(), ...Object.keys(this.seen)]) if (!work.has(rel)) now.rels.add(rel)
      if (now === held) now.all = false
    }
    if (!only) await this.missed(store, work, unknown)
    const paths = new Set(
      [...store.keys(), ...work.keys(), ...Object.keys(this.seen).filter((rel) => !only || only.has(rel))].filter(
        (rel) => !unknown(rel),
      ),
    )
    const files = [...paths].filter((rel) => !(store.get(rel)?.dir ?? work.get(rel)?.dir ?? this.seen[rel]?.dir))
    for (const rel of files.sort()) await this.file(rel, store.get(rel), work.get(rel)).catch(this.failed(rel))
    const left = new Set<string>()
    for (const { path, entry } of await this.folder.list()) if (entry.key) left.add(path)
    for (const rel of Object.keys(this.seen)) if (!this.seen[rel]?.dir) left.add(rel)
    const holding = new Set([...left].flatMap(parentsOf))
    const filed = new Set(files)
    const dirs = [...paths].filter((rel) => !filed.has(rel))
    for (const rel of dirs.sort()) {
      await this.dir(rel, store.get(rel), work.get(rel), holding.has(rel)).catch(this.failed(rel))
    }
  }
  private async missed(
    store: ReadonlyMap<string, unknown>,
    work: ReadonlyMap<string, Listed>,
    unknown: (rel: string) => boolean,
  ): Promise<void> {
    const held = Object.keys(this.seen).filter((rel) => store.has(rel) && !this.seen[rel]?.dir)
    const lost = held.filter((rel) => !work.has(rel) && !unknown(rel))
    const words = new Set<string | undefined>()
    for (const [rel, { dir }] of lost.length > 1 ? work : []) {
      const bytes = dir || this.seen[rel] ? null : await this.disk.read(rel)
      if (bytes) words.add(await sha256(bytes))
    }
    const nowhere = lost.filter((rel) => !words.has(this.seen[rel]?.hash))
    if (tooMany({ lost: nowhere.length, of: held.length })) for (const rel of nowhere) this.forget(rel)
  }
  private async align(work: Map<string, Listed>): Promise<boolean> {
    const key = (rel: string) => this.folder.keyOf(rel)
    const recorded = () => new Map(Object.keys(this.seen).map((rel) => [key(rel), rel]))
    const forms = new Map<string, number>()
    for (const rel of work.keys()) forms.set(key(rel), (forms.get(key(rel)) ?? 0) + 1)
    let seen = recorded()
    let aligned = false
    for (const rel of [...work.keys()].sort()) {
      if (forms.get(key(rel)) !== 1) {
        this.warn(`${rel} and another name here are one name to the store, so only one of them is carried`)
        continue
      }
      const was = seen.get(key(rel))
      const there = this.folder.atNow(rel) ? this.folder.spelled(rel) : rel
      const named = there !== rel && was === rel ? there : rel
      if (there !== rel) {
        const moving = named === rel ? this.folder.move(there, rel) : this.disk.rename(rel, named)
        if (!(await moving.then(() => true, this.failed(rel)))) continue
        aligned = true
      }
      if (was === undefined || was === named) continue
      this.moveSeen(was, named)
      seen = recorded()
    }
    return aligned
  }
  private async stamped(only: ReadonlySet<string>): Promise<Listed[]> {
    const out: Listed[] = []
    for (const rel of only) {
      const stamp = await this.disk.stamp(rel)
      const path = joinPath(this.disk.root, rel)
      if (stamp) out.push({ path, dir: false, id: null, ...stamp })
      else if (await this.disk.isDir(rel)) out.push({ path, dir: true, id: null, size: 0, mtime: 0 })
      else if (await this.disk.maybeThere(rel))
        out.push({ path, dir: false, id: null, size: 0, mtime: 0, unlisted: true })
    }
    return out
  }
  private async file(rel: string, store: { modified: number } | undefined, work: Stamp | undefined): Promise<void> {
    const was = this.seen[rel]
    const theirs = once(() => this.noted(rel, this.disk.read(rel)))
    const mine = once(() => this.noted(rel, this.storeBytes(rel)))
    const workSame = () => this.unchanged(was, sameStamp(work ?? null, was ?? null), theirs)
    const storeSame = () => this.unchanged(was, store?.modified === was?.modified, mine)
    if (store && work) {
      const [workKept, storeKept] = [await workSame(), await storeSame()]
      if (workKept && storeKept) return
      if (storeKept) return this.toStore(rel, work, store.modified, theirs)
      if (workKept) return this.toWork(rel, work, store.modified, mine)
      const [ours, held] = await Promise.all([mine(), theirs()])
      if (!ours || !held) return
      if (same(ours, held)) {
        this.record(rel, work, store.modified, await sha256(ours))
        return
      }
      const stuck = `${rel} changed on both sides, and its copy beside did not read back as written, so both are left as they are`
      if (this.told.has(stuck)) return
      if (await this.keepBeside(rel, held)) return this.toWork(rel, work, store.modified, mine)
      this.warn(stuck)
      return
    }
    if (store) {
      if (!(await storeSame())) return this.toWork(rel, null, store.modified, mine)
      if (!(await this.still(rel, null, store.modified))) return
      await this.folder.remove(rel, store.modified)
      if (!this.folder.atNow(rel)) this.forget(rel)
      return
    }
    if (work) {
      if (!(await workSame())) return this.toStore(rel, work, null, theirs)
      if (!(await this.still(rel, work, null))) return
      await this.disk.remove(rel, false)
      this.forget(rel)
      return
    }
    this.forget(rel)
  }
  private async dir(
    rel: string,
    store: { modified: number } | undefined,
    work: Listed | undefined,
    holding: boolean,
  ): Promise<void> {
    const was = this.seen[rel]
    if (store && work) {
      this.recordDir(rel)
      return
    }
    if (store) {
      if (was && !holding) await this.folder.remove(rel, store.modified)
      else await this.disk.mkdir(rel)
    } else if (work) {
      if (was && !holding) await this.disk.remove(rel, true)
      else await this.folder.mkdir(rel)
    }
    if (store || work) this.recordDir(rel)
    else this.forget(rel)
  }
  private async keepBeside(rel: string, theirs: Uint8Array) {
    const slash = rel.lastIndexOf('/')
    const name = rel.slice(slash + 1)
    const beside = `${rel.slice(0, slash + 1)}${copyName(name.startsWith('.') ? name.slice(1) : name)}`
    for (let counter = 1; ; counter += 1) {
      const at = numbered(beside, counter)
      const there = await this.disk.stamp(at)
      if (there ? !same(await this.disk.read(at), theirs) : await this.disk.isDir(at)) continue
      const entry = this.folder.atNow(at)
      if (entry && !same(await this.storeBytes(at), theirs)) continue
      const modified = entry ? entry.modified : await this.intoStore(at, theirs, null)
      if (modified === null) continue
      if (!same(await this.storeBytes(at), theirs)) {
        if (!entry) await this.folder.remove(at, modified)
        return false
      }
      await this.toWork(at, there, modified, () => Promise.resolve(theirs))
      return true
    }
  }
  private async toStore(rel: string, seen: Stamp, was: number | null, theirs: () => Promise<Uint8Array | null>) {
    const bytes = await theirs()
    if (!bytes) return
    if (!(await this.still(rel, seen, was))) return
    if (!same(bytes, await this.storeBytes(rel))) await this.intoStore(rel, bytes, was)
    const modified = this.folder.atNow(rel)?.modified
    if (modified === undefined || !same(await this.storeBytes(rel), bytes)) return
    this.record(rel, seen, modified, await sha256(bytes))
  }
  private async toWork(rel: string, seen: Stamp | null, modified: number, mine: () => Promise<Uint8Array | null>) {
    const bytes = await mine()
    if (!bytes) return
    const there = seen ? await this.disk.read(rel) : null
    if (!(await this.still(rel, seen, modified)) || (seen && !there)) return
    const stamp = same(bytes, there) ? seen : await this.disk.write(rel, bytes)
    if (!stamp || !same(await this.disk.read(rel), bytes)) return
    this.record(rel, stamp, modified, await sha256(bytes))
  }
  private async fromStore(changes: readonly InternalChange[]) {
    if (this.stopped) return
    const touched = new Set<string>()
    for (const one of changes) {
      if (one.kind === 'renamed' && (await this.renamedInStore(one.from, one.path, one.dir))) {
        continue
      }
      for (const rel of [one.path, ...(one.kind === 'renamed' ? [one.from] : [])]) {
        if (!carried(rel)) continue
        this.touch(touched, rel)
        if (one.dir) {
          for (const { path } of await this.folder.list()) {
            if (path.startsWith(`${rel}/`)) touched.add(path)
          }
        }
      }
    }
    if (touched.size) await this.settle(touched)
  }
  private touch(touched: Set<string>, rel: string) {
    touched.add(rel)
    for (const seen of Object.keys(this.seen)) if (seen.startsWith(`${rel}/`)) touched.add(seen)
  }
  private async renamedInStore(from: string, to: string, dir: boolean): Promise<boolean> {
    const was = this.seen[from]
    if (!was || !carried(from) || !carried(to) || this.seen[to]) return false
    const stamp = await this.disk.stamp(from)
    if (!dir && (stamp?.size !== was.size || stamp.mtime !== was.mtime)) return false
    const moved = await this.disk.rename(from, to).catch(() => undefined)
    if (moved === undefined) return false
    this.moveSeen(from, to)
    return true
  }
  private moveSeen(from: string, to: string) {
    for (const rel of Object.keys(this.seen)) {
      if (rel !== from && !rel.startsWith(`${from}/`)) continue
      const was = this.seen[rel]
      Reflect.deleteProperty(this.seen, rel)
      if (was) this.seen[`${to}${rel.slice(from.length)}`] = was
    }
    this.keep()
  }
  private async fromWork(news: SpaceNews) {
    if (this.stopped) return
    if (news.scan) return this.settle(null)
    const touched = new Set<string>()
    for (const one of news.changes) {
      const rel = relOf(this.disk.root, one.path)
      if (rel === null || !rel) continue
      if (one.kind === 'renamed') {
        const from = relOf(this.disk.root, one.from)
        if (from && (await this.renamedInWork(from, rel))) continue
        if (from && carried(from)) touched.add(from)
      }
      if (!carried(rel)) continue
      this.touch(touched, rel)
    }
    if (touched.size) await this.settle(touched)
  }
  private async renamedInWork(from: string, to: string): Promise<boolean> {
    const was = this.seen[from]
    if (!was || !carried(from) || !carried(to) || this.seen[to]) return false
    const entry = this.folder.atNow(from)
    if (entry?.modified !== was.modified || (this.folder.atNow(to) ?? entry) !== entry) return false
    await this.folder.move(from, to)
    this.moveSeen(from, to)
    return true
  }
}
export function workFolderOf(folder: string): string {
  const cut = folder.replace(/[\\/]+$/, '')
  const at = Math.max(cut.lastIndexOf('/'), cut.lastIndexOf('\\'))
  const home = at < 0 ? '' : cut.slice(0, at)
  return joinPath(home ? joinPath(home, WORK) : WORK, spelled(cut).split('/').pop() ?? '')
}
const taken = (path: string) => crate<boolean>('path_taken', { path }).catch(() => false)
function crateDisk(folder: string): WorkDisk {
  const root = workFolderOf(folder)
  const at = (rel: string) => (rel ? joinPath(root, diskPath(rel)) : root)
  const back = (path: string) => {
    const rel = relOf(root, path)
    return rel ? joinPath(root, ordenPath(rel)) : path
  }
  const stampAt = (rel: string) => readDisk('file_stamp', { path: at(rel) }, crate)
  const stamp = async (rel: string): Promise<Stamp | null> => {
    const read = await stampAt(rel)
    return read.kind === 'there' ? { size: read.value.len, mtime: read.value.modified } : null
  }
  return {
    root,
    list: async () => (await scanWorking(root)).map((one) => ({ ...one, path: back(one.path) })),
    read: (rel) =>
      crate<ArrayBuffer>('read_file', { path: at(rel) }).then(
        (bytes) => new Uint8Array(bytes),
        () => null,
      ),
    async write(rel, bytes) {
      await crate('write_bytes', { path: at(rel), bytes })
      return stamp(rel)
    },
    stamp,
    isDir: async (rel) => (await stampAt(rel)).kind === 'gone' && (await taken(at(rel))),
    rootThere: () =>
      crate<unknown>('root_there', { path: root }).then(
        (there) => there === true,
        () => false,
      ),
    maybeThere: (rel) => crate<boolean>('file_there', { path: at(rel) }).catch(() => true),
    mkdir: (rel) => crate('create_folder', { path: at(rel) }),
    remove: (rel, dir) =>
      crate<undefined>(dir ? 'remove_empty_folder' : 'delete_note', { path: at(rel) }).catch(() => undefined),
    async rename(from, to) {
      await crate('rename_note', { from: at(from), to: at(to) })
      return stamp(to)
    },
    async watch(heard) {
      await watchWorking(root, (news) =>
        heard({
          ...news,
          changes: news.changes.map((one) =>
            one.kind === 'renamed'
              ? { ...one, path: back(one.path), from: back(one.from) }
              : { ...one, path: back(one.path) },
          ),
        }),
      )
      return () => void unwatchWorking(root).catch(() => undefined)
    },
    loadSeen: () => lookThrough(crate, joinPath(folder, WORK_KEPT)),
    saveSeen: (text) =>
      crate<undefined>('write_bytes', {
        path: joinPath(folder, WORK_KEPT),
        bytes: encoder.encode(text),
      }),
  }
}
interface Held {
  ready: Promise<void>
  done: Promise<void>
  stop: AbortController
}
const held = new Map<string, Held>()
const lockOf = (folder: string) => `orden:working:${folder}`
function keep(mount: Mounted, disk: (folder: string) => WorkDisk = crateDisk): Held {
  const key = mount.folder.name
  const had = held.get(key)
  if (had) return had
  const stop = new AbortController()
  let ready: () => void = () => undefined
  let finished: () => void = () => undefined
  const one: Held = {
    ready: new Promise<void>((done) => (ready = done)),
    done: new Promise<void>((done) => (finished = done)),
    stop,
  }
  held.set(key, one)
  const run = async () => {
    if (stop.signal.aborted) return
    const working = disk(key)
    const mirror = new Mirror(mount.folder, working)
    try {
      await mirror.start()
    } catch (error) {
      log('warn', `working folder ${working.root}: ${String(error)}`)
    }
    ready()
    await new Promise<void>((done) => {
      if (stop.signal.aborted) done()
      else stop.signal.addEventListener('abort', () => done(), { once: true })
    })
    await mirror.stop()
  }
  const running = () => run().finally(finished)
  void (async () => {
    const locks = locksHere()
    if (!locks || !(await locksWork(locks))) return running()
    const got = await ifFree(locks, lockOf(key), running)
    if (got === 'broken') return running()
    if (got === 'taken') {
      ready()
      stop.signal.addEventListener('abort', finished, { once: true })
      heldForLife(lockOf(key), running, stop.signal)
    }
  })()
  return one
}
export async function workingPath(path: string): Promise<string | null> {
  const found = mountOf(path)
  if (!found) return null
  await keep(found.mount).ready
  const root = workFolderOf(found.mount.folder.name)
  return found.inside ? joinPath(root, diskPath(found.inside)) : root
}
export async function diskPathOf(path: string): Promise<string> {
  return mountOf(path) ? ((await workingPath(path).catch(() => null)) ?? path) : path
}
export async function workingFolder(path: string): Promise<string | null> {
  const found = mountOf(path)
  const entry = found?.inside ? await found.mount.folder.at(found.inside) : null
  return workingPath(entry && !entry.key ? path : (found?.mount.root ?? path))
}
export async function keepWorking(root?: string): Promise<void> {
  const found = root === undefined ? null : mountOf(root)
  for (const mount of found ? [found.mount] : root === undefined ? mounts() : []) {
    if (await taken(workFolderOf(mount.folder.name))) keep(mount)
  }
}
export async function letGoWorking(folder: string, then?: 'gone') {
  const one = held.get(folder)
  held.delete(folder)
  if (one) {
    one.stop.abort()
    await one.done
  }
  if (then === 'gone') {
    await crate('delete_folder', { path: workFolderOf(folder) }).catch(() => undefined)
  }
}
export async function movedWorking(from: string, to: string, root: string) {
  const was = workFolderOf(from)
  if (!(await taken(was))) return
  await crate('rename_note', { from: was, to: workFolderOf(to) }).catch(() => undefined)
  await keepWorking(root)
}
