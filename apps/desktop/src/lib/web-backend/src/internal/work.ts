import { diskPath, endedWith, ordenPath } from '@orden/markdown/disk-names'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import { numbered } from '@orden/markdown/paths'
import { ASIDE, ChangedSince, contentsOf, outOfSight, type Read, sameFile, wasOf } from '@orden/contracts'
import {
  absentFrom,
  deletedOver,
  endingOf,
  folderOf,
  heldForLife,
  holdIfFree,
  type InFolder,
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
  UNTOLD_ROOT,
  unshownBeside,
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
import type { Listing } from '../web/store'
import { parentsOf } from './difference'
import { type Check, type InternalFolder, movedChange } from './folder'
import { type Mounted, mountOf, mounts } from './roots'

export const WORK = '.work'
export const WORK_KEPT = '.work.json'
const SINCE_KEPT = '.work.since.json'
const MOST_SINCE = 64
type Hash = string | null
export interface Stamp {
  size: number
  mtime: number
  mark?: string | undefined
}
export interface Was extends Stamp {
  modified: number
  hash?: string
  dir?: true
}
const stampOf = ({ size, mtime, mark }: Stamp): Stamp => ({ size, mtime, mark })
type Renamed = Extract<SpaceChange, { kind: 'renamed' }>
export type There = Stamp | 'dir' | 'unread' | null
export interface WorkDisk {
  readonly root: string
  list(): Promise<Listed[]>
  read(rel: string): Promise<Uint8Array | null>
  write(rel: string, bytes: Uint8Array, over: Hash): Promise<void>
  look(rel: string): Promise<There>
  unshownIn(folder: string): Promise<readonly InFolder[] | null>
  identity(): Promise<RootId | null>
  mkdir(rel: string): Promise<void>
  remove(rel: string, over: Hash): Promise<void>
  rmdir(rel: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  watch(heard: (news: SpaceNews) => void): Promise<() => void>
  loadSeen(): Promise<Read>
  saveSeen(text: string): Promise<unknown>
  loadSince(): Promise<Read>
  saveSince(text: string): Promise<unknown>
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
const namedAs = (path: string, other: string) => path.slice(0, path.lastIndexOf('/') + 1) + nameOf(other)
const movedTo = (to: string, from: string, path: string) =>
  [to, ...path.split('/').slice(from.split('/').length)].join('/')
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
function next(own: readonly (Hash | undefined)[], store: Hash, work: Hash): Step {
  if (store === work) return 'none'
  if (own.includes(work)) return 'to work'
  if (own.every((one) => one === store)) return 'to store'
  if (work === null) return 'to work'
  return store === null ? 'to store' : 'both'
}
const ROOT = '.root'
type Laying = Record<string, Hash>
interface Known extends Was {
  path: string
}
interface Base {
  root: RootId | null
  seen: Record<string, Known>
  laying: Laying
}
type Kept = { [ROOT]?: { id: RootId | null; at?: string; laying?: Laying } } & Record<string, Was | null>
function baseOf(read: Read, later: Read, keyOf: (path: string) => string): Base {
  const none = { root: null, seen: {}, laying: {} }
  if (read.kind === 'gone' || (read.kind === 'text' && !read.text.trim())) return none
  const [value, changed] = [read, later].map((one) => (one.kind === 'text' ? parsed(one.text) : null))
  if (!isRecord(value) || (later.kind !== 'gone' && !isRecord(changed))) {
    const unread = [read, later].some((one) => one.kind === 'unread')
    log('warn', `work: the kept record will not ${unread ? 'read' : 'parse'}, so this pass merges without it`)
    return none
  }
  const { [ROOT]: whole, ...seen } = value as Kept
  const { [ROOT]: since, ...lines } = (changed ?? {}) as Kept
  const root = whole?.at && whole.at === since?.at ? since : whole
  const last = new Map<string, Known | null>()
  for (const [path, was] of [...Object.entries(seen), ...Object.entries(root === whole ? {} : lines)])
    last.set(keyOf(path), was && { ...was, path })
  const laying = Object.entries(root?.laying ?? {}).map(([path, hash]) => [keyOf(path), hash] as const)
  return {
    root: root?.id ?? null,
    seen: Object.fromEntries([...last].flatMap(([key, was]) => (was ? [[key, was] as const] : []))),
    laying: Object.fromEntries(laying),
  }
}
export class Mirror {
  private seen: Base['seen'] = {}
  private laying: Laying = {}
  private at: string | null = null
  private readonly since = new Set<string>()
  private unsaved = false
  private turn: Promise<unknown> = Promise.resolve()
  private stops: (() => void)[] = []
  private root: RootId | null = null
  private told = new Map<string, string>()
  constructor(
    private readonly folder: InternalFolder,
    private readonly disk: WorkDisk,
  ) {}
  private queue(run: () => Promise<void>): Promise<void> {
    const mine = this.turn.then(run).finally(() => this.save())
    this.turn = mine.catch((error: unknown) => this.warn(String(error)))
    return mine
  }
  async start(): Promise<void> {
    if ((await this.disk.identity()) === null) await this.disk.mkdir('')
    const base = baseOf(await this.disk.loadSeen(), await this.disk.loadSince(), this.key)
    ;({ root: this.root, seen: this.seen, laying: this.laying } = base)
    this.stops.push(
      this.folder.readable((now) => {
        if (now.kind === 'readable') void this.queue(() => this.settle(null))
      }),
    )
    this.stops.push(
      this.folder.heard((changes) => {
        void this.queue(() => this.heard(changes, ({ from, path, dir }) => this.renamedInStore(from, path, dir)))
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
    const first = () =>
      this.queue(async () => {
        await this.settle(null)
        await this.saveAll()
      })
    await first()
      .catch(first)
      .catch(() => undefined)
  }
  async stop(): Promise<void> {
    for (const stop of this.stops.splice(0)) stop()
    if (!this.root) return
    await this.queue(() => this.settle(null)).catch(() => undefined)
    await this.queue(() => this.saveAll()).catch(() => undefined)
  }
  settled(): Promise<void> {
    return this.turn.then(() => undefined)
  }
  private readonly key = (path: string) => this.folder.keyOf(path)
  private named(path: string): string {
    return this.seen[this.key(path)]?.path ?? this.folder.spelled(path)
  }
  private async save() {
    if (!this.unsaved) return
    if (!this.at || this.since.size > MOST_SINCE) return this.saveAll()
    await this.disk.saveSince(this.kept(this.at, [...this.since]))
    this.unsaved = false
  }
  private async saveAll() {
    this.at = null
    const at = crypto.randomUUID()
    await this.disk.saveSeen(this.kept(at, Object.keys(this.seen)))
    this.at = at
    this.since.clear()
    this.unsaved = false
  }
  private kept(at: string, keys: string[]): string {
    const lines = keys.map((key) => {
      const { path, ...was } = this.seen[key] ?? {}
      return path === undefined ? [key, null] : [path, was]
    })
    return JSON.stringify({ [ROOT]: { id: this.root, at, laying: this.laying }, ...Object.fromEntries(lines) })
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
  private put(key: string, was: Known | null, laying?: Hash) {
    const [had, laid] = [this.seen[key], this.laying[key]]
    if (was) this.seen[key] = was
    else Reflect.deleteProperty(this.seen, key)
    if (laying === undefined) {
      Reflect.deleteProperty(this.laying, key)
      this.told.delete(key)
    } else this.laying[key] = laying
    if (
      laid === laying &&
      had?.path === was?.path &&
      had?.hash === was?.hash &&
      had?.dir === was?.dir &&
      had?.mark === was?.mark &&
      (!was?.dir || had?.modified === was.modified)
    )
      return
    this.since.add(key)
    this.unsaved = true
  }
  private record(path: string, hash: Hash, stamps = { size: -1, mtime: 0, modified: 0 }, laying?: Hash) {
    this.put(this.key(path), hash === null ? null : { ...stamps, hash, path }, laying)
  }
  private known(): string[] {
    return [...Object.keys(this.seen), ...Object.keys(this.laying)]
  }
  private own(rel: string, unhashed?: Hash): (Hash | undefined)[] {
    const was = this.seen[rel]
    const base = was ? (was.hash ?? unhashed) : null
    return Object.hasOwn(this.laying, rel) ? [base, this.laying[rel]] : [base]
  }
  private async settle(only: ReadonlyMap<string, string> | null): Promise<void> {
    const store = new Map<string, { dir: boolean; modified: number }>()
    for (const { path, entry } of await this.folder.list()) {
      const key = this.key(path)
      if (carried(path) && (!only || only.has(key))) {
        store.set(key, { dir: !entry.key, modified: entry.modified })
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
      if (this.root !== null) [this.seen, this.laying] = [{}, {}]
    }
    for (const one of looked.files) {
      const rel = within(this.disk.root, one.path)
      if (!rel || !carried(rel)) continue
      const key = this.key(rel)
      if (one.unlisted) unread.push(key)
      if (!one.dir && one.unlisted) continue
      if (work.has(key))
        this.warn(`${rel} and another name here are one name to the store, so only one of them is carried`)
      if (!work.has(key) || rel === this.named(rel)) work.set(key, { ...one, path: rel })
    }
    if (!only) await this.align(work)
    const covered = (rel: string) => unread.some((one) => rel === one || rel.startsWith(`${one}/`))
    const held = Object.keys(this.seen).filter((rel) => store.has(rel))
    const unlisted = () => held.filter((rel) => !work.has(rel) && !covered(rel))
    unread.push(...(await this.left(unlisted())))
    const missing = unlisted()
    const strange = unread.filter((rel) => this.seen[rel]?.dir ?? !this.seen[rel])
    const lost = await this.nowhere(missing, work, strange)
    const missed = missedBy(only ? 1 : this.files(lost), only ? 1 : this.files(held), strange)
    const waits = new Set(missed ? [] : missing)
    const unknown = (rel: string) => !work.has(rel) && (waits.has(rel) || covered(rel))
    if (missed && !absentFrom(this.root, looked.now, missed)) for (const rel of lost) this.put(rel, null)
    if (this.root !== looked.now) {
      this.root = looked.now
      this.at = null
      this.unsaved = true
    }
    const paths = new Set(
      [...store.keys(), ...work.keys(), ...this.known().filter((rel) => !only || only.has(rel))].filter(
        (rel) => !unknown(rel),
      ),
    )
    const files = [...paths].filter((rel) => !(store.get(rel)?.dir ?? work.get(rel)?.dir ?? this.seen[rel]?.dir))
    const moved = new Set([...paths].flatMap((rel) => (store.has(rel) ? [] : this.own(rel))))
    for (const rel of files.sort()) {
      await this.file(rel, store.get(rel), work.get(rel), moved).catch(this.failed(rel))
    }
    await this.lay()
    const stored = await this.folder.list()
    const holding = new Set(stored.flatMap(({ path, entry }) => (entry.key ? parentsOf(this.key(path)) : [])))
    const filed = new Set(files)
    const dirs = [...paths].filter((rel) => !filed.has(rel)).sort()
    const going = dirs.filter((rel) => this.deletedInStore(rel))
    for (const rel of dirs) {
      if (!work.has(rel) && !this.folder.atNow(rel)) {
        this.put(rel, null)
        continue
      }
      if ([rel, ...parentsOf(rel)].some((one) => this.deletedInStore(one))) continue
      await this.dir(rel, work.get(rel), holding.has(rel)).catch(this.failed(rel))
    }
    for (const rel of going.reverse()) await this.dirGoes(rel, work.get(rel)).catch(this.failed(rel))
  }
  private async left(unlisted: readonly string[]): Promise<string[]> {
    const out: string[] = []
    const folders = new Map<string, ReturnType<typeof unshownBeside>>()
    for (const rel of unlisted) {
      const was = this.seen[rel]
      if (!was || was.dir) continue
      const above = folderOf(was.path)
      const aside = await outOfSight(was, async () => {
        const asked = folders.get(above) ?? unshownBeside(above, (folder) => this.disk.unshownIn(folder))
        folders.set(above, asked)
        return (await asked)?.filter(({ path }) => !carried(path)) ?? null
      })
      if (aside && was.mark !== ASIDE) this.put(rel, { ...was, mark: ASIDE }, this.laying[rel])
      if (aside !== false) out.push(rel)
    }
    return out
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
    for (const [rel, { dir, path }] of missing.length ? work : []) {
      if (dir || this.seen[rel]) continue
      const bytes = await this.disk.read(path)
      if (bytes) words.add(await sha256(bytes))
      else unread.push(rel)
    }
    return missing.filter((rel) => !this.own(rel).some((one) => words.has(one)))
  }
  private async align(work: ReadonlyMap<string, Listed>): Promise<void> {
    for (const [key, one] of [...work].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const [was, { path }] = [this.seen[key], one]
      const stored = this.folder.spelled(path)
      if (nameOf(path) !== nameOf(stored)) {
        const toWork = was && nameOf(was.path) === nameOf(path)
        const to = namedAs(path, stored)
        const moving = toWork ? this.disk.rename(path, to) : this.folder.move(stored, namedAs(stored, path))
        if (!(await moving.then((moved) => moved !== false, this.failed(key)))) continue
        for (const under of toWork ? work.values() : [])
          if (under === one || under.path.startsWith(`${path}/`)) under.path = to + under.path.slice(path.length)
      }
      if (was && was.path !== one.path) this.put(key, { ...was, path: one.path }, this.laying[key])
    }
  }
  private async stamped(only: ReadonlyMap<string, string>): Promise<Listed[]> {
    const out: Listed[] = []
    for (const rel of only.values()) {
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
    work: Listed | undefined,
    moved: ReadonlySet<Hash | undefined>,
  ): Promise<void> {
    const was = this.seen[rel]
    const path = work?.path ?? this.named(rel)
    const storeKept = store?.modified === was?.modified
    const workKept = was && work ? sameFile(was, work) : was === work
    if (was && storeKept && workKept && !Object.hasOwn(this.laying, rel)) {
      if (was.mark === undefined && work?.mark !== undefined) this.put(rel, { ...was, mark: work.mark })
      return
    }
    const ours = await wordsIn('the store', store, () => this.folder.read(rel))
    const theirs = await wordsIn('the working folder', work, () => this.disk.read(path))
    const unhashed = storeKept ? ours.hash : workKept ? theirs.hash : ''
    const step = next(this.own(rel, unhashed), ours.hash, theirs.hash)
    if (step === 'to store') return this.toStore(path, theirs, ours.hash, work)
    if (step === 'both' && (was || !moved.has(theirs.hash))) await this.keepBeside(path, theirs)
    if (step !== 'none') this.record(path, theirs.hash, undefined, ours.hash)
    else this.record(path, ours.hash, store && work && { ...stampOf(work), modified: store.modified })
  }
  private async lay() {
    const laying = Object.entries(this.laying)
    if (laying.length) await this.save()
    for (const [key, hash] of laying) await this.toWork(this.named(key), hash).catch(this.failed(key))
  }
  private async toWork(path: string, hash: Hash) {
    const ours = await wordsIn('the store', this.folder.atNow(path)?.key, () => this.folder.read(path))
    if (ours.hash !== hash) throw new ChangedSince(path)
    const over = this.seen[this.key(path)]?.hash ?? null
    await (ours.bytes ? this.disk.write(path, ours.bytes, over) : this.disk.remove(path, over))
    this.record(path, hash)
  }
  private deletedInStore(rel: string): boolean {
    return !!this.seen[rel]?.dir && !this.folder.atNow(rel)
  }
  private async dirGoes(rel: string, work: Listed | undefined): Promise<void> {
    if (work) await this.disk.rmdir(work.path)
    this.put(rel, null)
  }
  private async dir(rel: string, work: Listed | undefined, holding: boolean): Promise<void> {
    const stored = this.folder.atNow(rel)
    const path = work?.path ?? this.named(rel)
    if (stored && !work && !holding && this.seen[rel]?.modified === stored.modified) {
      if (await this.folder.remove(path, stored.modified)) this.put(rel, null)
      return
    }
    if (!work) await this.disk.mkdir(path)
    else if (!stored) await this.folder.mkdir(path)
    const { modified } = this.folder.atNow(path) ?? { modified: 0 }
    this.put(rel, { size: 0, mtime: 0, modified, dir: true, path })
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
      const wrote = await this.folder.write(rel, bytes, this.over(over))
      if (!wrote) throw new ChangedSince(rel)
      this.record(rel, hash, { ...stampOf(work), modified: wrote.modified })
    } else if (!(await this.disk.look(rel))) {
      if (!(await this.folder.remove(rel, this.over(over)))) throw new ChangedSince(rel)
      this.record(rel, null)
    }
  }
  private async heard(changes: readonly SpaceChange[], renamed: (one: Renamed) => Promise<boolean>) {
    const touched = new Map<string, string>()
    let respelled = false
    for (const one of changes) {
      if (one.kind === 'renamed' && (await renamed(one))) continue
      const stored = one.dir ? (await this.folder.list()).map(({ path }) => path) : []
      for (const rel of one.kind === 'renamed' ? [one.path, one.from] : [one.path]) {
        if (!carried(rel)) continue
        const key = this.key(rel)
        touched.set(key, rel)
        respelled ||= rel !== this.named(rel)
        for (const under of [...stored, ...this.known()])
          if (this.key(under).startsWith(`${key}/`)) touched.set(this.key(under), this.named(under))
      }
    }
    if (touched.size) await this.settle(respelled ? null : touched)
  }
  private under(path: string): string[] {
    const own = this.key(path)
    return [...new Set(this.known())].filter((key) => key === own || key.startsWith(`${own}/`))
  }
  private async renamed(from: string, to: string, move: (was: Known) => Promise<boolean>) {
    const was = this.seen[this.key(from)]
    if (!was || !carried(from) || !carried(to) || this.seen[this.key(to)]) return false
    const moved = await move(was).catch(() => false)
    if (moved) this.moveSeen(from, to)
    return moved
  }
  private readonly renamedInStore = (from: string, to: string, dir: boolean) =>
    this.renamed(from, to, async (was) => {
      const there = dir ? null : await this.disk.read(was.path)
      const same = there !== null && (await sha256(there)) === was.hash
      const all = this.under(from)
      const pending = all.some((key) => Object.hasOwn(this.laying, key))
      if (dir ? pending : !same) throw new ChangedSince(from)
      const going = all.flatMap((key) => this.seen[key] ?? []).filter((one) => one.hash)
      for (const one of going) {
        this.put(this.key(movedTo(to, from, one.path)), null, one.hash)
        this.put(this.key(one.path), one, null)
      }
      await this.save()
      await this.disk.rename(was.path, to)
      for (const one of going) this.put(this.key(one.path), one)
      return true
    })
  private readonly renamedInWork = async (one: Renamed) => {
    const { from, path: to, dir } = one
    if (await this.renamed(from, to, () => this.folder.move(from, to))) return true
    const key = this.key(from)
    const was = this.seen[key]
    if (was && !was.dir && !dir) this.put(key, { ...was, ...stampOf(one), mark: '' }, this.laying[key])
    return false
  }
  private moveSeen(from: string, to: string) {
    for (const key of this.under(from)) {
      const [was, laying] = [this.seen[key], this.laying[key]]
      const path = movedTo(to, from, was?.path ?? key)
      this.put(key, null)
      this.put(this.key(path), was ? { ...was, path } : null, laying)
    }
  }
}
const taken = (path: string) => crate('path_taken', { path }).catch(() => false)
const recordOf = (folder: string) => ({
  loadSeen: () => lookThrough(crate, joinPath(folder, WORK_KEPT)),
  loadSince: () => lookThrough(crate, joinPath(folder, SINCE_KEPT)),
})
async function lastSeen(folder: InternalFolder): Promise<Base | null> {
  const kept = recordOf(folder.name)
  const [seen, since] = [await kept.loadSeen(), await kept.loadSince()]
  if ([seen, since].some((one) => one.kind === 'unread')) return null
  return baseOf(seen, since, (path) => folder.keyOf(path))
}
export async function carriedFrom(folder: InternalFolder, working: string): Promise<Listing> {
  const last = await lastSeen(folder)
  if (!last?.root || last.root !== (await rootIdentity(working))) return {}
  const sure = Object.values(last.seen).filter((one) => one.dir ?? one.mark !== '')
  return Object.fromEntries(sure.map(({ path, dir, mtime }) => [diskPath(path) + (dir ? '/' : ''), mtime]))
}
export async function ownWork(folder: InternalFolder, at = folder.name): Promise<string> {
  const id = await folder.identity()
  if (!id) throw new Error(`${folder.name} has no identity to name its working folder by`)
  return joinPath(joinPath(folderOf(at), WORK), endedWith(nameOf(at), `-${id.slice(0, 8)}`))
}
export async function withLitter(working: string, held: Listing): Promise<Listing> {
  const folders = ['', ...Object.keys(held).filter((one) => one.endsWith('/'))]
  const litter = folders.map(async (above) => {
    const files = await crate('unshown_in', { path: above ? joinPath(working, above.slice(0, -1)) : working }).catch(
      () => [],
    )
    const left = files.filter(({ name }) => name !== '.git' && isHousekeeping(name))
    return left.map(({ name, mtime }) => [above + name, mtime] as const)
  })
  return { ...held, ...Object.fromEntries((await Promise.all(litter)).flat()) }
}
async function workOf(folder: InternalFolder): Promise<string> {
  const own = await ownWork(folder)
  const former = joinPath(folderOf(own), nameOf(folder.name))
  const there = await rootIdentity(former)
  if (there === null || there === UNTOLD_ROOT) return own
  const last = await lastSeen(folder)
  if (!last) throw new Error(`whose ${former} is could not be read`)
  if (last.root === there) return former
  if (last.root !== null && !(await taken(own)))
    log('warn', `${former} is not the folder last seen there, so it is left`)
  return own
}
export async function workThere(folder: InternalFolder): Promise<string | null> {
  if (!(await taken(joinPath(folder.name, WORK_KEPT)))) return null
  const at = await workOf(folder)
  return (await taken(at)) ? at : null
}
function crateDisk(folder: string, root: string): WorkDisk {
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
    async write(rel, bytes, over) {
      await writeBytesOver(crate, at(rel), bytes, await holding(rel, over))
    },
    async look(rel) {
      const path = at(rel)
      const read = await readDisk('file_stamp', { path }, crate)
      if (read.kind === 'there') return { size: read.value.len, mtime: read.value.modified, mark: read.value.mark }
      if (read.kind === 'gone' && (await taken(path))) return 'dir'
      return (await crate('file_there', { path }).catch(() => true)) ? 'unread' : null
    },
    unshownIn: (folder) => crate('unshown_in', { path: at(folder) }).catch(() => null),
    identity: () => rootIdentity(root),
    mkdir: (rel) => crate('create_folder', { path: at(rel) }),
    async remove(rel, over) {
      await deletedOver(crate, at(rel), await holding(rel, over))
    },
    async rmdir(rel) {
      if ((await crate('remove_empty_folder', { path: at(rel) })) === 'filled') throw new ChangedSince(rel)
    },
    rename: (from, to) => crate('rename_note', { from: at(from), to: at(to) }),
    async watch(heard) {
      await watchWorking(root, (news) => heard({ ...news, changes: news.changes.map((one) => movedChange(one, back)) }))
      return () => void unwatchWorking(root).catch(() => undefined)
    },
    ...recordOf(folder),
    saveSeen: (text) => keepOwn(crate, joinPath(folder, WORK_KEPT), text),
    saveSince: (text) => keepOwn(crate, joinPath(folder, SINCE_KEPT), text),
  }
}
interface Held {
  at: Promise<string>
  ready: Promise<void>
  letGo(): Promise<void>
}
const held = new Map<string, Held>()
const lockOf = (folder: string) => `orden:working:${folder}`
function keep({ folder }: Mounted): Held {
  const key = folder.name
  const had = held.get(key)
  if (had) return had
  const at = workOf(folder)
  const stop = new AbortController()
  const stopped = new Promise((done) => stop.signal.addEventListener('abort', done, { once: true }))
  let begun: () => void = () => undefined
  const ready = new Promise<void>((done) => (begun = done))
  let life = Promise.resolve()
  const live = async () => {
    if (stop.signal.aborted) return
    const working = crateDisk(key, await at)
    const mirror = new Mirror(folder, working)
    await mirror.start().catch((error: unknown) => log('warn', `working folder ${working.root}: ${String(error)}`))
    begun()
    await stopped
    await mirror.stop()
  }
  const failed = (error: unknown) => {
    log('warn', `working folder ${key}: ${String(error)}`)
    begun()
  }
  const run = () => (life = live().catch(failed))
  const one = {
    at,
    ready,
    letGo() {
      stop.abort()
      begun()
      return life
    },
  }
  held.set(key, one)
  at.catch(() => held.get(key) === one && held.delete(key))
  void holdIfFree(lockOf(key)).then((free) => {
    if (free) return run().finally(free)
    begun()
    heldForLife(lockOf(key), run, stop.signal)
    return undefined
  }, failed)
  return one
}
export async function workingPath(path: string): Promise<string | null> {
  const found = mountOf(path)
  if (!found) return null
  const { at, ready } = keep(found.mount)
  await ready
  const root = await at
  return found.inside ? joinPath(root, diskPath(found.inside)) : root
}
export async function diskPathOf(path: string): Promise<string> {
  return mountOf(path) ? ((await workingPath(path).catch(quietly)) ?? path) : path
}
async function ownFolder(path: string): Promise<string | null> {
  const found = mountOf(path)
  const entry = found?.inside ? await found.mount.folder.at(found.inside) : null
  return !found?.inside || (entry && !entry.key) ? workingPath(path) : null
}
export async function workingFolder(path: string): Promise<string | null> {
  return (await ownFolder(path)) ?? workingPath(mountOf(path)?.mount.root ?? path)
}
export async function onlyWorkingFolder(path: string): Promise<string> {
  const folder = await ownFolder(path)
  if (folder === null) throw new Error(`${path} is not a folder here`)
  return folder
}
export async function workFolders(root: string): Promise<string[]> {
  const folder = mountOf(root)?.mount.folder
  if (!folder) return [root]
  const [now, own] = [await workOf(folder), await ownWork(folder)]
  return [...new Set([now, own, joinPath(folderOf(own), nameOf(folder.name))])]
}
export async function keepWorking(root?: string): Promise<void> {
  for (const mount of root === undefined ? mounts() : [mountOf(root)?.mount]) {
    if (mount && (await workThere(mount.folder).catch(quietly))) keep(mount)
  }
}
export async function letGoWorking(folder: string) {
  const one = held.get(folder)
  held.delete(folder)
  await one?.letGo()
}
