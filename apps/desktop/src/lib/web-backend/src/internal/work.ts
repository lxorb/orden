import { diskPath, ordenPath } from '@orden/markdown/disk-names'
import { numbered } from '@orden/markdown/paths'
import { ChangedSince, contentsOf, type Read, wasOf } from '@orden/contracts'
import {
  absentFrom,
  afterQuiet,
  deletedOver,
  heldForLife,
  ifFree,
  locksHere,
  locksWork,
  log,
  joinPath,
  lookedAt,
  lookThrough,
  ONE,
  readDisk,
  type RootId,
  rootIdentity,
  sha256,
  writeBytesOver,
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
import type { Check, InternalChange, InternalFolder } from './folder'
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
  write(rel: string, bytes: Uint8Array, over: string | null): Promise<unknown>
  stamp(rel: string): Promise<Stamp | null>
  isDir(rel: string): Promise<boolean>
  identity(): Promise<RootId | null>
  maybeThere(rel: string): Promise<boolean>
  mkdir(rel: string): Promise<void>
  remove(rel: string, over: string | null): Promise<unknown>
  rmdir(rel: string): Promise<void>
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
const LONGEST_NAME = 255
function copyBeside(rel: string, counter: number): string {
  const [, folder = '', name = '', ending = ''] = /^(.*\/)?\.?(.*?)(\.[^.\s]{1,16})?$/su.exec(rel) ?? []
  const tail = numbered(' copy', counter) + ending
  const stem = Array.from(name)
  while (encoder.encode(diskPath(stem.join('') + tail)).length > LONGEST_NAME) stem.pop()
  return folder + stem.join('') + tail
}
interface Words {
  bytes: Uint8Array | null
  hash: string | null
}
async function wordsIn(side: string, there: unknown, read: () => Promise<Uint8Array | null>): Promise<Words> {
  if (!there) return { bytes: null, hash: null }
  const bytes = await read()
  if (!bytes) throw new Error(`it could not be read in ${side}`)
  return { bytes, hash: await sha256(bytes) }
}
type Step = 'none' | 'to store' | 'to work' | 'both'
function next(base: string | null, store: string | null, work: string | null): Step {
  if (store === work) return 'none'
  if (work === base) return 'to work'
  if (store === base) return 'to store'
  if (work === null) return 'to work'
  return store === null ? 'to store' : 'both'
}
function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
const ROOT = '.root'
interface Base {
  root: RootId | null
  seen: Seen
}
function baseOf(read: Read): Base {
  const out: Base = { root: null, seen: {} }
  if (read.kind === 'gone' || (read.kind === 'text' && !read.text.trim())) return out
  const value = read.kind === 'text' ? parsed(read.text) : null
  if (typeof value !== 'object' || value === null) {
    log(
      'warn',
      `work: the kept record will not ${read.kind === 'unread' ? 'read' : 'parse'}, so this pass merges without it`,
    )
    return out
  }
  const { [ROOT]: root, ...rels } = value as Record<string, unknown>
  if (typeof root === 'object' && root && 'id' in root && typeof root.id === 'string') out.root = root.id
  for (const [rel, was] of Object.entries(rels)) {
    if (typeof was !== 'object' || was === null) continue
    const one = was as Record<string, unknown>
    if (typeof one.size !== 'number' || typeof one.mtime !== 'number') continue
    if (typeof one.modified !== 'number') continue
    out.seen[rel] = {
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
  private readonly saving = afterQuiet(() => writing(this.save()), SAVE_AFTER, 5 * SAVE_AFTER)
  private stops: (() => void)[] = []
  private stopped = false
  private root: RootId | null = null
  private told = new Map<string, string>()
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
    if ((await this.disk.identity()) === null) await this.disk.mkdir('')
    const base = baseOf(await this.disk.loadSeen())
    this.root = base.root
    this.seen = base.seen
    this.stops.push(
      this.folder.readable((now) => {
        if (now.kind === 'readable') void this.queue(() => this.settle(null))
      }),
    )
    this.stops.push(
      this.folder.heard((changes) => {
        void this.queue(() => this.fromStore(changes))
      }),
    )
    const unwatch = await this.disk.watch((news) => {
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
    const kept = this.root === null ? this.seen : { [ROOT]: { id: this.root }, ...this.seen }
    await this.disk.saveSeen(JSON.stringify(kept)).catch(() => undefined)
  }
  private failed(rel: string) {
    return (error: unknown) => this.warn(`${rel} was left as it is: ${String(error)}`, rel)
  }
  private warn(said: string, about = said) {
    if (this.told.get(about) !== said) log('warn', `working folder ${this.disk.root}: ${said}`)
    this.told.set(about, said)
  }
  private over(hash: string | null): Check {
    return async (there) => {
      const bytes = there?.key ? await this.folder.bytes.read(there.key) : null
      return (bytes && (await sha256(bytes))) === hash
    }
  }
  private record(rel: string, hash: string | null, stamps = { size: -1, mtime: 0, modified: 0 }) {
    if (hash === null) Reflect.deleteProperty(this.seen, rel)
    else this.seen[rel] = { ...stamps, hash }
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
  private async settle(only: ReadonlySet<string> | null, aligned = false): Promise<void> {
    const store = new Map<string, { dir: boolean; modified: number }>()
    for (const { path, entry } of await this.folder.list()) {
      if (carried(path) && (!only || only.has(path))) {
        store.set(path, { dir: !entry.key, modified: entry.modified })
      }
    }
    const work = new Map<string, Listed>()
    const unread: string[] = []
    const looked = await lookedAt(
      () => this.disk.identity(),
      async () => ({ files: only ? await this.stamped(only) : await this.disk.list() }),
    )
    if (!looked) throw new Error(`${this.disk.root} is gone`)
    if (looked.now !== this.root) {
      if (only) return this.settle(null)
      if (this.root !== null) this.seen = {}
    }
    for (const one of looked.files) {
      const rel = relOf(this.disk.root, one.path)
      if (!rel || !carried(rel)) continue
      if (one.unlisted) unread.push(rel)
      if (one.dir || !one.unlisted) work.set(rel, one)
    }
    if (!aligned && (await this.align(work))) return this.settle(only, true)
    const unknown = (rel: string) => !work.has(rel) && unread.some((one) => rel === one || rel.startsWith(`${one}/`))
    const held = Object.keys(this.seen).filter((rel) => store.has(rel))
    const missing = held.filter((rel) => !work.has(rel) && !unknown(rel))
    const lost = only ? missing : await this.nowhere(missing, work)
    const missed = only ? ONE : { lost: this.files(lost), of: this.files(held) }
    if (!absentFrom(this.root, looked.now, missed)) for (const rel of lost) this.forget(rel)
    if (this.root !== looked.now) {
      this.root = looked.now
      this.keep()
    }
    const paths = new Set(
      [...store.keys(), ...work.keys(), ...Object.keys(this.seen).filter((rel) => !only || only.has(rel))].filter(
        (rel) => !unknown(rel),
      ),
    )
    const files = [...paths].filter((rel) => !(store.get(rel)?.dir ?? work.get(rel)?.dir ?? this.seen[rel]?.dir))
    for (const rel of files.sort()) {
      await this.file(rel, store.get(rel), work.get(rel)).then(() => this.told.delete(rel), this.failed(rel))
    }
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
  private files(rels: readonly string[]): number {
    return rels.filter((rel) => !this.seen[rel]?.dir).length
  }
  private async nowhere(missing: readonly string[], work: ReadonlyMap<string, Listed>): Promise<string[]> {
    const words = new Set<string>()
    for (const [rel, { dir }] of missing.length > 1 ? work : []) {
      const bytes = dir || this.seen[rel] ? null : await this.disk.read(rel)
      if (bytes) words.add(await sha256(bytes))
    }
    return missing.filter((rel) => !words.has(this.seen[rel]?.hash ?? ''))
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
    const storeKept = store?.modified === was?.modified
    const workKept = work?.size === was?.size && work?.mtime === was?.mtime
    if (was && storeKept && workKept) return
    const ours = await wordsIn('the store', store, () => this.folder.read(rel))
    const theirs = await wordsIn('the working folder', work, () => this.disk.read(rel))
    const unhashed = storeKept ? ours.hash : workKept ? theirs.hash : ''
    const step = next(was ? (was.hash ?? unhashed) : null, ours.hash, theirs.hash)
    if (step === 'to store') return this.toStore(rel, theirs, ours.hash, work)
    if (step === 'both') await this.keepBeside(rel, theirs)
    if (step !== 'none') return this.toWork(rel, ours, theirs.hash)
    this.record(rel, ours.hash, store && work && { size: work.size, mtime: work.mtime, modified: store.modified })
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
      if (was && !holding) await this.disk.rmdir(rel)
      else await this.folder.mkdir(rel)
    }
    if (store || work) this.recordDir(rel)
    else this.forget(rel)
  }
  private async keepBeside(rel: string, { bytes, hash }: Words) {
    for (let counter = 1; bytes; counter += 1) {
      const at = copyBeside(rel, counter)
      if (!(await this.disk.stamp(at)) && (await this.folder.write(at, bytes, null)) !== null) return
      if (await this.over(hash)(this.folder.atNow(at))) return
    }
  }
  private async toStore(rel: string, { bytes, hash }: Words, over: string | null, work: Stamp | undefined) {
    if (work && bytes) {
      const modified = await this.folder.write(rel, bytes, this.over(over))
      if (modified === null) throw new ChangedSince(rel)
      this.record(rel, hash, { size: work.size, mtime: work.mtime, modified })
    } else if (!(await this.disk.maybeThere(rel))) {
      if (!(await this.folder.remove(rel, this.over(over)))) throw new ChangedSince(rel)
      this.forget(rel)
    }
  }
  private async toWork(rel: string, { bytes, hash }: Words, over: string | null) {
    await (bytes ? this.disk.write(rel, bytes, over) : this.disk.remove(rel, over))
    this.record(rel, hash)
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
    const kept = entry?.modified === was.modified || (!!was.hash && (await this.over(was.hash)(entry)))
    if (!kept || (this.folder.atNow(to) ?? entry) !== entry) return false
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
  const holding = async (rel: string, over: string | null) => {
    const there = await lookThrough(crate, at(rel))
    if (contentsOf(there) !== over) throw new ChangedSince(rel)
    return wasOf(there)
  }
  return {
    root,
    list: async () => (await scanWorking(root)).map((one) => ({ ...one, path: back(one.path) })),
    read: (rel) =>
      crate<ArrayBuffer>('read_file', { path: at(rel) }).then(
        (bytes) => new Uint8Array(bytes),
        () => null,
      ),
    write: async (rel, bytes, over) => writeBytesOver(crate, at(rel), bytes, await holding(rel, over)),
    stamp,
    isDir: async (rel) => (await stampAt(rel)).kind === 'gone' && (await taken(at(rel))),
    identity: () => rootIdentity(root),
    maybeThere: (rel) => crate<boolean>('file_there', { path: at(rel) }).catch(() => true),
    mkdir: (rel) => crate('create_folder', { path: at(rel) }),
    remove: async (rel, over) => deletedOver(crate, at(rel), await holding(rel, over)),
    rmdir: (rel) => crate<undefined>('remove_empty_folder', { path: at(rel) }).catch(() => undefined),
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
