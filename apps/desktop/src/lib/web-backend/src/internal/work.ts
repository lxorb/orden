import { diskPath, endedWith, ordenPath } from '@orden/markdown/disk-names'
import { numbered } from '@orden/markdown/paths'
import { ChangedSince, contentsOf, type Read, wasOf } from '@orden/contracts'
import {
  absentFrom,
  deletedOver,
  endingOf,
  folderOf,
  heldForLife,
  holdIfFree,
  isRecord,
  joinPath,
  keepOwn,
  log,
  lookedAt,
  lookThrough,
  missedBy,
  nameOf,
  parsed,
  quietly,
  readDisk,
  type RootId,
  rootIdentity,
  sha256,
  within,
  writeBytesOver,
} from '../../../platform/src/api'
import {
  invoke as crate,
  type Listed,
  scanWorking,
  type SpaceChange,
  type SpaceNews,
  unwatchWorking,
  watchWorking,
} from '../../../crate/src/api'
import { parentsOf } from './difference'
import { type Check, type InternalFolder, movedChange } from './folder'
import { type Mounted, mountOf, mounts } from './roots'

export const WORK = '.work'
export const WORK_KEPT = '.work.json'
const MOST_HELD = 32 * 1024 * 1024
type Hash = string | null
export interface Was {
  size: number
  mtime: number
  modified: number
  hash?: Hash | Hash[]
  dir?: true
}
export type Seen = Record<string, Was>
export interface Stamp {
  size: number
  mtime: number
}
export type There = Stamp | 'dir' | 'unread' | null
export interface WorkDisk {
  readonly root: string
  list(): Promise<Listed[]>
  read(rel: string): Promise<Uint8Array | null>
  write(rel: string, bytes: Uint8Array, over: Hash): Promise<unknown>
  look(rel: string): Promise<There>
  identity(): Promise<RootId | null>
  mkdir(rel: string): Promise<unknown>
  remove(rel: string, over: Hash): Promise<unknown>
  rmdir(rel: string): Promise<unknown>
  rename(from: string, to: string): Promise<unknown>
  watch(heard: (news: SpaceNews) => void): Promise<() => void>
  loadSeen(): Promise<Read>
  saveSeen(text: string): Promise<unknown>
}
const JUNK = /^(~\$|thumbs\.db$|desktop\.ini$|Icon\r$)/i
export function carried(rel: string): boolean {
  if (rel === '.Inbox.md') return true
  return rel.split('/').every((part) => !!part && !part.startsWith('.') && !JUNK.test(part))
}
function copyBeside(rel: string, counter: number): string {
  const at = rel.lastIndexOf('/') + 1
  const name = rel.slice(at).replace(/^\./, '')
  const ending = endingOf(name) ?? ''
  return rel.slice(0, at) + endedWith(name.slice(0, name.length - ending.length), numbered(' copy', counter) + ending)
}
interface Words {
  bytes: Uint8Array | null
  hash: Hash
}
async function wordsIn(side: string, there: unknown, read: () => Promise<Uint8Array | null>): Promise<Words> {
  if (!there) return { bytes: null, hash: null }
  const bytes = await read()
  if (!bytes) throw new Error(`it could not be read in ${side}`)
  return { bytes, hash: await sha256(bytes) }
}
type Step = 'none' | 'to store' | 'to work' | 'both'
const ownIn = (was: Was | undefined, unhashed?: Hash) => [was?.hash ?? unhashed].flat()
function next(own: readonly (Hash | undefined)[], store: Hash, work: Hash): Step {
  if (store === work) return 'none'
  if (own.includes(work)) return 'to work'
  if (own.every((one) => one === store)) return 'to store'
  if (work === null) return 'to work'
  return store === null ? 'to store' : 'both'
}
const ROOT = '.root'
interface Base {
  root: RootId | null
  seen: Seen
}
function baseOf(read: Read): Base {
  if (read.kind === 'gone' || (read.kind === 'text' && !read.text.trim())) return { root: null, seen: {} }
  const value = read.kind === 'text' ? parsed(read.text) : null
  if (!isRecord(value)) {
    log(
      'warn',
      `work: the kept record will not ${read.kind === 'unread' ? 'read' : 'parse'}, so this pass merges without it`,
    )
    return { root: null, seen: {} }
  }
  const { [ROOT]: root, ...seen } = value as { [ROOT]?: { id: RootId } } & Seen
  return { root: root?.id ?? null, seen }
}
export class Mirror {
  private seen: Seen = {}
  private turn: Promise<unknown> = Promise.resolve()
  private unsaved = false
  private due: (Words & { rel: string; over: Hash })[] = []
  private held = 0
  private stops: (() => void)[] = []
  private root: RootId | null = null
  private told = new Map<string, string>()
  constructor(
    private readonly folder: InternalFolder,
    private readonly disk: WorkDisk,
  ) {}
  private queue(run: () => Promise<void>): Promise<void> {
    const mine = this.turn.then(run).finally(() => this.save())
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
        void this.queue(() => this.heard(changes, this.renamedInStore))
      }),
    )
    const inWork = (one: SpaceChange) => movedChange(one, (path) => within(this.disk.root, path) ?? '')
    this.stops.push(
      await this.disk.watch((news) => {
        void this.queue(() =>
          news.scan
            ? this.settle(null)
            : this.heard(
                news.changes.map(inWork).filter((one) => one.path),
                this.renamedInWork,
              ),
        )
      }),
    )
    await this.queue(() => this.settle(null)).catch(() => undefined)
  }
  async stop(): Promise<void> {
    for (const stop of this.stops.splice(0)) stop()
    await this.turn
  }
  settled(): Promise<void> {
    return this.turn.then(() => undefined)
  }
  private async save() {
    if (!this.unsaved) return
    const kept = this.root === null ? this.seen : { [ROOT]: { id: this.root }, ...this.seen }
    await this.disk.saveSeen(JSON.stringify(kept))
    this.unsaved = false
  }
  private failed(rel: string) {
    return (error: unknown) => this.warn(`${rel} was left as it is: ${String(error)}`, rel)
  }
  private warn(said: string, about = said) {
    if (this.told.get(about) !== said) log('warn', `working folder ${this.disk.root}: ${said}`)
    this.told.set(about, said)
  }
  private over(hash: Hash): Check {
    return async (there) => {
      const bytes = there?.key ? await this.folder.bytes.read(there.key) : null
      return (bytes && (await sha256(bytes))) === hash
    }
  }
  private put(rel: string, was: Was | null) {
    if (was) this.seen[rel] = was
    else Reflect.deleteProperty(this.seen, rel)
    this.unsaved = true
  }
  private record(rel: string, hash: Hash | Hash[], stamps = { size: -1, mtime: 0, modified: 0 }) {
    this.put(rel, hash === null ? null : { ...stamps, hash })
    if (!Array.isArray(hash)) this.told.delete(rel)
  }
  private recordDir(rel: string) {
    const entry = this.folder.atNow(rel)
    this.put(rel, entry && { size: 0, mtime: 0, modified: entry.modified, dir: true })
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
      const rel = within(this.disk.root, one.path)
      if (!rel || !carried(rel)) continue
      if (one.unlisted) unread.push(rel)
      if (one.dir || !one.unlisted) work.set(rel, one)
    }
    if (!aligned && (await this.align(work))) return this.settle(only, true)
    const covered = (rel: string) => unread.some((one) => rel === one || rel.startsWith(`${one}/`))
    const held = Object.keys(this.seen).filter((rel) => store.has(rel) && !ownIn(this.seen[rel]).includes(null))
    const missing = held.filter((rel) => !work.has(rel) && !covered(rel))
    const strange = unread.filter((rel) => this.seen[rel]?.dir ?? !this.seen[rel])
    const lost = await this.nowhere(missing, work, strange)
    const missed = missedBy(only ? 1 : this.files(lost), only ? 1 : this.files(held), strange)
    const waits = new Set(missed ? [] : missing)
    const unknown = (rel: string) => !work.has(rel) && (waits.has(rel) || covered(rel))
    if (missed && !absentFrom(this.root, looked.now, missed)) for (const rel of lost) this.put(rel, null)
    if (this.root !== looked.now) {
      this.root = looked.now
      this.unsaved = true
    }
    const paths = new Set(
      [...store.keys(), ...work.keys(), ...Object.keys(this.seen).filter((rel) => !only || only.has(rel))].filter(
        (rel) => !unknown(rel),
      ),
    )
    const files = [...paths].filter((rel) => !(store.get(rel)?.dir ?? work.get(rel)?.dir ?? this.seen[rel]?.dir))
    const moved = new Set([...paths].flatMap((rel) => (store.has(rel) ? [] : ownIn(this.seen[rel]))))
    for (const rel of files.sort()) {
      await this.file(rel, store.get(rel), work.get(rel), moved).catch(this.failed(rel))
      if (this.held > MOST_HELD) await this.lay()
    }
    await this.lay()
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
  private async nowhere(
    missing: readonly string[],
    work: ReadonlyMap<string, Listed>,
    unread: string[],
  ): Promise<string[]> {
    const words = new Set<Hash | undefined>()
    for (const [rel, { dir }] of missing.length ? work : []) {
      if (dir || this.seen[rel]) continue
      const bytes = await this.disk.read(rel)
      if (bytes) words.add(await sha256(bytes))
      else unread.push(rel)
    }
    return missing.filter((rel) => !ownIn(this.seen[rel]).some((one) => words.has(one)))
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
      const there = await this.disk.look(rel)
      const none = { path: joinPath(this.disk.root, rel), dir: there === 'dir', id: null, size: 0, mtime: 0 }
      if (there)
        out.push(there === 'unread' ? { ...none, unlisted: true } : there === 'dir' ? none : { ...none, ...there })
    }
    return out
  }
  private async file(
    rel: string,
    store: { modified: number } | undefined,
    work: Stamp | undefined,
    moved: ReadonlySet<Hash | undefined>,
  ): Promise<void> {
    const was = this.seen[rel]
    const storeKept = store?.modified === was?.modified
    const workKept = work?.size === was?.size && work?.mtime === was?.mtime
    if (was && storeKept && workKept) return
    const ours = await wordsIn('the store', store, () => this.folder.read(rel))
    const theirs = await wordsIn('the working folder', work, () => this.disk.read(rel))
    const unhashed = storeKept ? ours.hash : workKept ? theirs.hash : ''
    const step = next(ownIn(was, was ? unhashed : null), ours.hash, theirs.hash)
    if (step === 'to store') return this.toStore(rel, theirs, ours.hash, work)
    if (step === 'both' && (was || !moved.has(theirs.hash))) await this.keepBeside(rel, theirs)
    if (step !== 'none') {
      this.record(rel, [theirs.hash, ours.hash])
      this.due.push({ rel, over: theirs.hash, ...ours })
      this.held += ours.bytes?.byteLength ?? 0
      return
    }
    this.record(rel, ours.hash, store && work && { size: work.size, mtime: work.mtime, modified: store.modified })
  }
  private async lay() {
    const due = this.due.splice(0)
    this.held = 0
    if (due.length) await this.save()
    for (const { rel, bytes, hash, over } of due) {
      const laid = bytes ? this.disk.write(rel, bytes, over) : this.disk.remove(rel, over)
      await laid.then(() => this.record(rel, hash), this.failed(rel))
    }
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
    else this.put(rel, null)
  }
  private async keepBeside(rel: string, { bytes, hash }: Words) {
    for (let counter = 1; bytes; counter += 1) {
      const at = copyBeside(rel, counter)
      const there = await this.disk.look(at)
      if ((!there || there === 'unread') && (await this.folder.write(at, bytes, null)) !== null) return
      if (await this.over(hash)(this.folder.atNow(at))) return
    }
  }
  private async toStore(rel: string, { bytes, hash }: Words, over: Hash, work: Stamp | undefined) {
    if (work && bytes) {
      const modified = await this.folder.write(rel, bytes, this.over(over))
      if (modified === null) throw new ChangedSince(rel)
      this.record(rel, hash, { size: work.size, mtime: work.mtime, modified })
    } else if (!(await this.disk.look(rel))) {
      if (!(await this.folder.remove(rel, this.over(over)))) throw new ChangedSince(rel)
      this.record(rel, null)
    }
  }
  private async heard(
    changes: readonly SpaceChange[],
    renamed: (from: string, to: string, dir: boolean) => Promise<boolean>,
  ) {
    const touched = new Set<string>()
    for (const one of changes) {
      if (one.kind === 'renamed' && (await renamed(one.from, one.path, one.dir))) continue
      const stored = one.dir ? (await this.folder.list()).map(({ path }) => path) : []
      for (const rel of one.kind === 'renamed' ? [one.path, one.from] : [one.path]) {
        if (!carried(rel)) continue
        touched.add(rel)
        for (const under of [...stored, ...Object.keys(this.seen)]) if (under.startsWith(`${rel}/`)) touched.add(under)
      }
    }
    if (touched.size) await this.settle(touched)
  }
  private async renamed(from: string, to: string, move: (was: Was) => Promise<unknown>) {
    const was = this.seen[from]
    if (!was || !carried(from) || !carried(to) || this.seen[to]) return false
    const moved = await move(was).then(
      () => true,
      () => false,
    )
    if (moved) this.moveSeen(from, to)
    return moved
  }
  private readonly renamedInStore = (from: string, to: string, dir: boolean) =>
    this.renamed(from, to, async (was) => {
      const there = dir ? null : await this.disk.look(from)
      const same = typeof there === 'object' && there?.size === was.size && there.mtime === was.mtime
      if (!dir && !same) throw new ChangedSince(from)
      await this.disk.rename(from, to)
    })
  private readonly renamedInWork = (from: string, to: string) =>
    this.renamed(from, to, () => this.folder.move(from, to))
  private moveSeen(from: string, to: string) {
    for (const rel of Object.keys(this.seen)) {
      if (rel !== from && !rel.startsWith(`${from}/`)) continue
      const was = this.seen[rel]
      Reflect.deleteProperty(this.seen, rel)
      if (was) this.seen[`${to}${rel.slice(from.length)}`] = was
    }
    this.unsaved = true
  }
}
export const workFolderOf = (folder: string): string => joinPath(joinPath(folderOf(folder), WORK), nameOf(folder))
const taken = (path: string) => crate('path_taken', { path }).catch(() => false)
function crateDisk(folder: string): WorkDisk {
  const root = workFolderOf(folder)
  const at = (rel: string) => (rel ? joinPath(root, diskPath(rel)) : root)
  const back = (path: string) => {
    const rel = within(root, path)
    return rel ? joinPath(root, ordenPath(rel)) : path
  }
  const holding = async (rel: string, over: Hash) => {
    const there = await lookThrough(crate, at(rel))
    if ((await contentsOf(there, sha256)) !== over) throw new ChangedSince(rel)
    return wasOf(there)
  }
  return {
    root,
    list: async () => (await scanWorking(root)).map((one) => ({ ...one, path: back(one.path) })),
    read: (rel) =>
      crate('read_file', { path: at(rel) }).then(
        (bytes) => new Uint8Array(bytes),
        () => null,
      ),
    write: async (rel, bytes, over) => writeBytesOver(crate, at(rel), bytes, await holding(rel, over)),
    async look(rel) {
      const path = at(rel)
      const read = await readDisk('file_stamp', { path }, crate)
      if (read.kind === 'there') return { size: read.value.len, mtime: read.value.modified }
      if (read.kind === 'gone' && (await taken(path))) return 'dir'
      return (await crate('file_there', { path }).catch(() => true)) ? 'unread' : null
    },
    identity: () => rootIdentity(root),
    mkdir: (rel) => crate('create_folder', { path: at(rel) }),
    remove: async (rel, over) => deletedOver(crate, at(rel), await holding(rel, over)),
    rmdir: (rel) => crate('remove_empty_folder', { path: at(rel) }).catch(() => undefined),
    rename: (from, to) => crate('rename_note', { from: at(from), to: at(to) }),
    async watch(heard) {
      await watchWorking(root, (news) => heard({ ...news, changes: news.changes.map((one) => movedChange(one, back)) }))
      return () => void unwatchWorking(root).catch(() => undefined)
    },
    loadSeen: () => lookThrough(crate, joinPath(folder, WORK_KEPT)),
    saveSeen: (text) => keepOwn(crate, joinPath(folder, WORK_KEPT), text),
  }
}
interface Held {
  ready: Promise<void>
  letGo(): Promise<void>
}
const held = new Map<string, Held>()
const lockOf = (folder: string) => `orden:working:${folder}`
function keep({ folder }: Mounted): Held {
  const key = folder.name
  const had = held.get(key)
  if (had) return had
  const stop = new AbortController()
  const stopped = new Promise((done) => stop.signal.addEventListener('abort', done, { once: true }))
  let begun: () => void = () => undefined
  const ready = new Promise<void>((done) => (begun = done))
  let life = Promise.resolve()
  const live = async () => {
    if (stop.signal.aborted) return
    const working = crateDisk(key)
    const mirror = new Mirror(folder, working)
    await mirror.start().catch((error: unknown) => log('warn', `working folder ${working.root}: ${String(error)}`))
    begun()
    await stopped
    await mirror.stop()
  }
  const run = () => (life = live())
  const one = {
    ready,
    letGo() {
      stop.abort()
      begun()
      return life
    },
  }
  held.set(key, one)
  void holdIfFree(lockOf(key)).then(
    (free) => {
      if (free) return run().finally(free)
      begun()
      heldForLife(lockOf(key), run, stop.signal)
      return undefined
    },
    (error: unknown) => {
      log('warn', `working folder ${key}: ${String(error)}`)
      begun()
    },
  )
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
  return mountOf(path) ? ((await workingPath(path).catch(quietly)) ?? path) : path
}
export async function workingFolder(path: string): Promise<string | null> {
  const found = mountOf(path)
  const entry = found?.inside ? await found.mount.folder.at(found.inside) : null
  return workingPath(entry && !entry.key ? path : (found?.mount.root ?? path))
}
export async function keepWorking(root?: string): Promise<void> {
  for (const mount of root === undefined ? mounts() : [mountOf(root)?.mount]) {
    if (mount && (await taken(workFolderOf(mount.folder.name)))) keep(mount)
  }
}
export async function letGoWorking(folder: string, then?: 'gone') {
  const one = held.get(folder)
  held.delete(folder)
  await one?.letGo()
  if (then === 'gone') {
    await crate('delete_folder', { path: workFolderOf(folder) }).catch(() => undefined)
  }
}
export async function movedWorking(from: string, to: string): Promise<boolean> {
  const was = workFolderOf(from)
  if (!(await taken(was))) return false
  await crate('rename_note', { from: was, to: workFolderOf(to) })
  return true
}
