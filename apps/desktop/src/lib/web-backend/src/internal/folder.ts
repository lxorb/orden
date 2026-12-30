import type { SpaceChange } from '../../../crate/src/api'
import { abreast, stands, type Windows } from '../../../platform/src/api'
import { nameKey } from '@orden/sync-core'
import type { Listing, Spots, Trashed } from '../web/store'
import { changesBetween, idOf, type InternalEntry, type Named, parentsOf } from './difference'
import { type Kept, lineOf, type Log, NOTHING, readLog, slotOf, stoodOf, type Told } from './log'
import { rehomed } from '../rehomed'

interface Under extends Named {
  key: string
  rest: string
}
export interface Arriving {
  bytes: Uint8Array
  modified?: number | undefined
  made?: number | undefined
}
export interface Coming {
  rest: string
  take: (() => Promise<Arriving>) | null
}
export interface InternalTrashed extends Trashed {
  held: [string, InternalEntry][]
}
export type Reading = { kind: 'readable' } | { kind: 'unreadable'; why: string }
export interface InternalBytes {
  readText(key: string): Promise<string | null>
  readTexts(keys: readonly string[]): Promise<(string | null)[]>
  read(key: string, piece?: Piece): Promise<Uint8Array | null>
  write(key: string, bytes: Uint8Array): Promise<void>
  rewrite(from: string, key: string, text: string): Promise<number | null>
  remove(key: string): Promise<void>
  log(): Promise<Uint8Array | null>
  slot(at: 0 | 1): Promise<Uint8Array | null>
  stands(was: Stood | null, at?: At): Promise<boolean>
  land(line: Uint8Array, was: Stood | null, whole: boolean, at?: At): Promise<boolean>
  drop(at: At): Promise<void>
  where(key: string): string
}
export type At = 'log' | 0 | 1
export interface Stood {
  length: number
  end: readonly number[]
}
export interface Piece {
  start?: number | undefined
  most?: number | undefined
}
export type Check = (there: InternalEntry | null) => Promise<boolean>
const still = async (there: InternalEntry | null, was: number | null | Check) =>
  typeof was === 'function' ? await was(there) : (there?.modified ?? null) === was
export interface InternalWorld {
  now(): number
  key(): string
  foldsCase: boolean
  exclusive?<T>(name: string, then: () => Promise<T>): Promise<T>
  windows?: Pick<Windows, 'ring' | 'reads'>
  formerGoes(): Promise<boolean>
}
export const foldedAs = (path: string, foldsCase: boolean) => (foldsCase ? nameKey(path) : path.normalize('NFC'))
const endingOf = (path: string) => /[^/](\.[a-z0-9]{1,8})$/i.exec(path)?.[1]?.toLowerCase() ?? ''
const rekeyed = (key: string, mark: string, path: string) => `${idOf(key) ?? key}~${mark}${endingOf(path)}`
export const movedChange = (one: SpaceChange, at: (path: string) => string): SpaceChange =>
  one.kind === 'renamed' ? { ...one, path: at(one.path), from: at(one.from) } : { ...one, path: at(one.path) }
const inListing = (listing: Listing, rel: string, { key, modified }: InternalEntry): boolean =>
  key ? listing[rel] === modified : Object.hasOwn(listing, `${rel}/`)
interface Waiting {
  change: (wrote: Set<string>) => boolean | Promise<boolean>
  begin?: ((wrote: Set<string>) => void) | undefined
  changed: boolean
  failed?: { error: unknown }
}
const encoder = new TextEncoder()
const MOST_TRIES = 20
const MOST_ADDED = 64 * 1024
export class InternalFolder {
  private paths = new Map<string, Named>()
  private told: typeof this.paths | null = null
  private trashed: InternalTrashed[] = []
  private id: string | undefined
  private gen = 0
  private log = { was: null as Stood | null, sum: 0, first: 0, whole: true }
  private covered: { mine: Named; by: InternalEntry }[] = []
  private former: { at: 0 | 1; was: Stood; sum: number } | null = null
  private last: Promise<unknown> = Promise.resolve()
  private waiting: Waiting[] = []
  private changing = false
  private readonly loose = new Set<string>()
  private readonly listeners = new Set<(changes: SpaceChange[]) => void>()
  private reading: Reading = { kind: 'readable' }
  private news = 1
  private known = 0
  private retired = false
  private readonly readers = new Set<(now: Reading) => void>()
  private readonly unheard: (() => void) | undefined
  private constructor(
    readonly name: string,
    readonly bytes: InternalBytes,
    private readonly world: InternalWorld,
  ) {
    this.unheard = world.windows?.reads(`internal:${name}`, () => {
      this.news += 1
      return this.fresh()
    })
  }
  static async open(name: string, bytes: InternalBytes, world: InternalWorld): Promise<InternalFolder> {
    const folder = new InternalFolder(name, bytes, world)
    await folder.fresh().catch(() => undefined)
    folder.fold()
    return folder
  }
  keyOf(path: string): string {
    return foldedAs(path, this.world.foldsCase)
  }
  get now(): Reading {
    return this.reading
  }
  readable(listener: (now: Reading) => void): () => void {
    this.readers.add(listener)
    return () => this.readers.delete(listener)
  }
  private become(now: Reading) {
    const was = this.reading.kind === 'unreadable'
    this.reading = now
    if ((now.kind === 'unreadable') !== was) for (const listener of [...this.readers]) listener(now)
  }
  private async load() {
    const { paths, news } = this
    const held = await Promise.all([this.bytes.log(), this.bytes.slot(0), this.bytes.slot(1)]).catch(
      (error: unknown) => {
        if (this.paths !== paths) return null
        this.become({ kind: 'unreadable', why: String(error) })
        throw error
      },
    )
    if (!held || this.paths !== paths) return
    const read = held.map(readLog)
    const [log = null, a = null, b = null] = read.map((one) => (one === 'torn' || one === 'foreign' ? null : one))
    const at = a && (!b || a.gen >= b.gen) ? 0 : 1
    const former = at ? b : a
    if (read.includes('foreign') || read[0] === 'torn' || (!log && !former && read.includes('torn'))) {
      this.become({ kind: 'unreadable', why: 'its index is not one this build can read' })
      stands(read.includes('foreign'), 'a kept space has an index this build can read')
      throw new Error(`the index of ${this.name} cannot be read`)
    }
    const names = (one: Log | null, other: Log | null) => !!one && !!other && one.changes[0]?.over === other.sum
    const [mine, theirs] = [names(former, log) ? null : log, names(log, former) ? null : former]
    const all = [...(mine?.changes ?? []), ...(theirs?.changes ?? [])]
    const slot = held[1 + at]
    this.former = former && slot ? { at, was: stoodOf(slot), sum: former.sum } : null
    this.log = {
      was: held[0] ? stoodOf(held[0]) : null,
      sum: log?.sum ?? 0,
      first: log?.first ?? 0,
      whole: !mine || !!theirs || mine.whole,
    }
    this.paths = new Map()
    this.id = all.at(-1)?.id
    this.gen = Math.max(log?.gen ?? 0, former?.gen ?? 0)
    const trashed = new Map<string, InternalTrashed>()
    this.covered = []
    for (const { paths, trash } of all) {
      const since = !!mine && paths === theirs?.changes[0]?.paths
      for (const [path, entry] of Object.entries(paths))
        if (entry) {
          const mine = this.paths.get(this.keyOf(path))
          const folder = since && !!entry.key && mine?.entry.key === null
          if (folder) this.covered.push({ mine: { path, entry }, by: mine.entry })
          else if (since && mine?.entry.key && mine.entry.key !== entry.key) this.covered.push({ mine, by: entry })
          if (!folder) this.place(path, entry)
        } else this.paths.delete(this.keyOf(path))
      for (const [id, one] of Object.entries(trash))
        if (one) trashed.set(id, one)
        else trashed.delete(id)
    }
    this.trashed = [...trashed.values()]
    this.known = news
    this.become({ kind: 'readable' })
  }
  async fresh(): Promise<void> {
    const { news } = this
    while (this.known < news && !this.changing) await this.load()
    const { told, paths } = this
    if (this.changing || told === paths) return
    this.told = paths
    if (!told) return
    const apart = (one: typeof paths, other: typeof paths) =>
      [...one].flatMap(([key, named]) => (other.get(key) === named ? [] : [named]))
    const changes = changesBetween(apart(told, paths), apart(paths, told))
    if (changes.length) for (const listener of [...this.listeners]) listener(changes)
  }
  async version(): Promise<number> {
    await this.fresh()
    return this.gen
  }
  heard(listener: (changes: SpaceChange[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private named(): Set<string> {
    const entries = [...this.paths.values(), ...this.trashed.flatMap((one) => one.held.map(([, entry]) => ({ entry })))]
    return new Set(entries.flatMap(({ entry }) => entry.key ?? []))
  }
  private async current(): Promise<void> {
    for (;;) {
      await this.fresh()
      if (await this.bytes.stands((this.former ?? this.log).was, this.former?.at)) return
      this.news += 1
    }
  }
  private async change(change: Waiting['change'], begin?: Waiting['begin']): Promise<boolean> {
    if (this.retired) throw new Error(`${this.name} has moved or gone`)
    const mine: Waiting = { change, begin, changed: false }
    this.waiting.push(mine)
    const run = () => this.together()
    const turn = this.last.then(() =>
      this.waiting.includes(mine) ? (this.world.exclusive?.(`orden:internal:${this.name}`, run) ?? run()) : undefined,
    )
    this.last = turn.catch(() => undefined)
    await turn.finally(() => (this.waiting = this.waiting.filter((one) => one !== mine)))
    if (mine.failed) throw mine.failed.error
    if (mine.changed) this.fold()
    return mine.changed
  }
  private async together(): Promise<void> {
    const all = this.waiting.splice(0)
    const wrote = new Set<string>()
    let spare: Iterable<string> = wrote
    const landed = async (): Promise<boolean> => {
      const left = all.filter((one) => !one.failed)
      if (!left.length) return true
      await this.current()
      const had = this.named()
      const { id, paths, trashed } = this
      this.changing = true
      this.paths = new Map(paths)
      this.trashed = [...trashed]
      const changed = () => left.some((one) => one.changed)
      let done = false
      try {
        await this.keepCovered()
        for (const one of left) one.begin?.(wrote)
        for (const one of left)
          try {
            one.changed = await one.change(wrote)
          } catch (error) {
            one.failed = { error }
            break
          }
        if (left.some((one) => one.failed)) return false
        if (changed()) spare = []
        else Object.assign(this, { paths, trashed })
        for (const key of wrote) this.loose.add(key)
        done = !changed() || (await this.persist({ paths, trashed }))
        spare = wrote
      } finally {
        this.changing = false
        if (!done) {
          Object.assign(this, { id, paths: new Map(paths), trashed })
          this.news += 1
        }
      }
      if (done && changed()) {
        spare = [...had, ...this.loose]
        this.loose.clear()
        this.world.windows?.ring(`internal:${this.name}`)
      }
      return done
    }
    try {
      for (let tries = 1; !(await landed()); tries += 1) {
        if (tries >= MOST_TRIES + all.length)
          throw new Error(`the index of ${this.name} changes each time it is written`)
      }
    } catch (error) {
      for (const one of all) one.failed ??= { error }
    }
    const named = this.named()
    const goes = (key: string) => this.bytes.remove(key).catch(() => this.loose.add(key))
    const unnamed = [...spare].filter((key) => !named.has(key))
    await abreast(unnamed, goes)
    await this.fresh().catch(() => undefined)
  }
  private async persist(before: Kept): Promise<boolean> {
    const now = { paths: this.paths, trashed: this.trashed }
    const told = { gen: this.gen + 1, id: this.id }
    const onlyLog = this.log.was && !this.former
    const landed =
      onlyLog || (await this.world.formerGoes()) ? await this.toLog(before, now, told) : await this.toSlot(now, told)
    if (!landed) return false
    this.gen = told.gen
    this.covered = []
    return true
  }
  private async toLog(before: Kept, now: Kept, told: Told): Promise<boolean> {
    const { former, log } = this
    const { was, whole } = log
    const { sum, bytes } = whole
      ? lineOf(NOTHING, now, { ...told, over: former?.sum }, 0)
      : lineOf(before, now, told, log.sum)
    if (!(await this.bytes.land(bytes, was, whole))) return false
    const stood = stoodOf(bytes, whole ? 0 : was?.length)
    this.log = { was: stood, sum, first: whole ? bytes.length : log.first, whole: false }
    if (former) for (const at of [former.at ? 0 : 1, former.at] as const) await this.bytes.drop(at)
    this.former = null
    return true
  }
  private async toSlot(now: Kept, told: Told): Promise<boolean> {
    const { former, log } = this
    const at = former?.at ?? 0
    const { sum, bytes } = slotOf(now, { ...told, over: log.was ? log.sum : undefined })
    if (!(await this.bytes.land(bytes, former?.was ?? null, true, at))) return false
    if (log.was) await this.bytes.drop('log')
    this.former = { at, was: stoodOf(bytes), sum }
    this.log = { was: null, sum: 0, first: 0, whole: true }
    return true
  }
  private grown(): boolean {
    return !this.log.whole && (this.log.was?.length ?? 0) > 2 * this.log.first + MOST_ADDED
  }
  private fold(): void {
    if (!this.grown()) return
    void this.change(() => this.grown() && (this.log.whole = true)).catch(() => undefined)
  }
  async retire(): Promise<void> {
    this.retired = true
    await this.last
    this.close()
  }
  close() {
    this.unheard?.()
    this.listeners.clear()
    this.readers.clear()
  }
  async identity(): Promise<string | null> {
    await this.fresh()
    if (this.id === undefined) {
      await this.change(() => {
        if (this.id !== undefined) return false
        this.id = this.world.key()
        return true
      })
    }
    return this.id ?? null
  }
  async at(path: string): Promise<InternalEntry | null> {
    await this.fresh()
    return this.atNow(path)
  }
  atNow(path: string): InternalEntry | null {
    return this.paths.get(this.keyOf(path))?.entry ?? null
  }
  spelled(path: string): string {
    return this.paths.get(this.keyOf(path))?.path ?? path
  }
  private place(path: string, entry: InternalEntry) {
    const own = Math.max(path.lastIndexOf('/'), 0)
    const at = this.spelled(path.slice(0, own)) + path.slice(own)
    this.paths.set(this.keyOf(at), { path: at, entry })
  }
  async holds(path: string): Promise<boolean> {
    return (await this.at(path)) !== null || !path
  }
  async list(): Promise<Named[]> {
    await this.fresh()
    return [...this.paths.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  }
  private under(path: string, beside: readonly string[] = []): Under[] {
    return ['', ...beside].flatMap((end) => {
      const own = this.keyOf(`${path}${end}`)
      const file = this.paths.get(own)
      if (file?.entry.key) return [{ ...file, key: own, rest: end }]
      const depth = own.split('/').length
      return [...this.paths].flatMap(([key, { path, entry }]) => {
        if (key !== own && !key.startsWith(`${own}/`)) return []
        const below = path.split('/').slice(depth)
        return { path, entry, key, rest: [end, ...below].join('/') }
      })
    })
  }
  private forget(going: readonly Under[]) {
    for (const one of going) this.paths.delete(one.key)
  }
  async through<T>(path: string, read: (entry: InternalEntry & { key: string }) => Promise<T | null | undefined>) {
    for (let entry = await this.at(path); entry?.key;) {
      const { key } = entry
      const got = await read({ ...entry, key })
      if (got !== null && got !== undefined) return got
      this.news += 1
      await this.change(() => false)
      entry = this.atNow(path)
      if (entry?.key === key) return undefined
    }
    return undefined
  }
  async readText(path: string): Promise<string | null> {
    return (await this.through(path, ({ key }) => this.bytes.readText(key))) ?? null
  }
  async read(path: string, piece?: Piece): Promise<Uint8Array | null> {
    return (await this.through(path, ({ key }) => this.bytes.read(key, piece))) ?? null
  }
  private folders(path: string, at: number): void {
    for (const folder of parentsOf(path).reverse()) {
      const there = this.atNow(folder)
      if (there?.key) throw new Error(`${folder} is a file`)
      if (!there) this.place(folder, { key: null, made: at, modified: at, size: 0 })
    }
  }
  mkdir(path: string): Promise<boolean> {
    return this.change(() => {
      const { size } = this.paths
      this.folders(`${path}/-`, this.world.now())
      return this.paths.size > size
    })
  }
  private ahead<T>(path: string, reads: (there: Named | undefined, wrote: Set<string>) => Promise<T | null>) {
    const own = this.keyOf(path)
    const above = own.slice(0, Math.max(own.lastIndexOf('/'), 0))
    const stands = () => [this.paths.get(own), this.paths.get(above)] as const
    let seen = stands()
    let next: Promise<T | null> = Promise.resolve(null)
    const begin = (wrote: Set<string>) => {
      seen = stands()
      const fresh = reads(seen[0], wrote)
      next = Promise.allSettled([next, fresh]).then(() => fresh)
      next.catch(() => undefined)
    }
    const now = (wrote: Set<string>) => {
      if (stands().some((one, at) => one !== seen[at])) begin(wrote)
      return next
    }
    return { begin, now }
  }
  async write(path: string, what: string | Uint8Array, was?: number | null | Check): Promise<InternalEntry | null> {
    const made = async (there: Named | undefined, wrote: Set<string>) => {
      if (was !== undefined && !(await still(there?.entry ?? null, was))) return null
      if (there && !there.entry.key) throw new Error(`${path} is a folder`)
      const at = Math.max(this.world.now(), (there?.entry.modified ?? 0) + 1)
      const from = there?.entry.key
      const key = from ? rekeyed(from, this.world.key(), path) : this.newKey(path)
      wrote.add(key)
      const rewrote = from && typeof what === 'string' ? await this.bytes.rewrite(from, key, what) : undefined
      const size = rewrote ?? (await this.keep(key, what))
      return { there, entry: { made: at, ...there?.entry, key, modified: at, size }, aside: rewrote === null }
    }
    let landed: InternalEntry | null = null
    const { begin, now } = this.ahead(path, made)
    const written = async (wrote: Set<string>) => {
      const next = await now(wrote)
      if (!next) return false
      const { there, entry, aside } = next
      this.folders(path, entry.modified)
      this.place(there?.path ?? path, entry)
      if (there && aside) this.trashed.push(this.setAside(there, entry.modified))
      landed = entry
      return true
    }
    return (await this.change(written, begin)) ? landed : null
  }
  private setAside({ path, entry }: Named, trashedAt: number): InternalTrashed {
    const name = path.slice(path.lastIndexOf('/') + 1)
    const id = `internal-${this.world.key()}`
    return { id, kind: 'note', name, from: path, trashedAt, apart: true, held: [['', entry]] }
  }
  private async keepCovered(): Promise<void> {
    for (const { mine, by } of this.covered) {
      const [ours, theirs] = by.key ? [await this.bytes.read(mine.entry.key ?? ''), await this.bytes.read(by.key)] : []
      if (theirs === null) this.place(mine.path, mine.entry)
      else if (theirs && ours?.length === theirs.length && ours.every((byte, at) => byte === theirs[at]))
        this.loose.add(mine.entry.key ?? '')
      else this.trashed.push(this.setAside(mine, this.world.now()))
    }
  }
  private async keep(key: string, what: string | Uint8Array): Promise<number> {
    const bytes = typeof what === 'string' ? encoder.encode(what) : what
    await this.bytes.write(key, bytes)
    return bytes.byteLength
  }
  async stamp(path: string, modified: number, made?: number): Promise<void> {
    await this.change(() => {
      const there = this.paths.get(this.keyOf(path))
      if (!there?.entry.key) throw new Error(`no file at ${path}`)
      this.place(there.path, { ...there.entry, modified, made: made ?? there.entry.made })
      return true
    })
  }
  private newKey(path: string): string {
    return `${this.world.key()}${endingOf(path)}`
  }
  private async ended(path: string, entry: InternalEntry, wrote: Set<string>): Promise<InternalEntry> {
    if (!entry.key || endingOf(entry.key) === endingOf(path)) return entry
    const bytes = await this.whole(path, entry.key)
    const key = rekeyed(entry.key, this.world.key(), path)
    wrote.add(key)
    await this.bytes.write(key, bytes)
    return { ...entry, key }
  }
  private free(from: string, to: string): boolean {
    const self = this.keyOf(from)
    const target = this.keyOf(to)
    if (target.startsWith(`${self}/`)) throw new Error(`${from} cannot go into itself`)
    return self === target || !this.atNow(to)
  }
  move(from: string, to: string, beside: readonly string[] = []): Promise<boolean> {
    return this.change(async (wrote) => {
      if (from === to || !this.atNow(from)) return false
      if (!this.free(from, to)) throw new Error(`something is at ${to} already`)
      const moving = this.under(
        from,
        beside.filter((end) => this.free(`${from}${end}`, `${to}${end}`)),
      )
      const landed: Named[] = []
      for (const was of moving) {
        const path = `${to}${was.rest}`
        landed.push({ path, entry: await this.ended(path, was.entry, wrote) })
      }
      this.folders(to, this.world.now())
      const was = this.spelled(from)
      const folder = !this.atNow(from)?.key
      this.forget(moving)
      for (const { path, entry } of landed) this.place(path, entry)
      if (folder) this.trashed = rehomed(this.trashed, was, this.spelled(to))
      return true
    })
  }
  copy(from: string, to: string, beside: readonly string[] = []): Promise<boolean> {
    return this.change((wrote) => {
      if (!this.atNow(from)) return false
      if (!this.free(from, to)) throw new Error(`something is at ${to} already`)
      const coming = this.under(
        from,
        beside.filter((end) => !this.atNow(`${to}${end}`)),
      )
      return this.brought(
        to,
        coming.map(({ rest, path, entry: { key } }) => ({
          rest,
          take: key ? async () => ({ bytes: await this.whole(path, key) }) : null,
        })),
        wrote,
      )
    })
  }
  async bring(to: string, coming: readonly Coming[], instead: readonly string[] = []): Promise<void> {
    await this.change((wrote) => {
      for (const path of instead) this.paths.delete(this.keyOf(path))
      if (this.atNow(to)) throw new Error(`something is at ${to} already`)
      return this.brought(to, coming, wrote)
    })
  }
  private async whole(path: string, key: string): Promise<Uint8Array> {
    const bytes = await this.bytes.read(key)
    if (!bytes) throw new Error(`${path} cannot be read`)
    return bytes
  }
  private async brought(to: string, coming: readonly Coming[], wrote: Set<string>): Promise<true> {
    this.land(await this.taken(to, coming, wrote))
    return true
  }
  private async taken(to: string, coming: readonly Coming[], wrote: Set<string>): Promise<Named[]> {
    const at = this.world.now()
    const made: Named[] = []
    for (const { rest, take } of coming) {
      const path = `${to}${rest}`
      const { bytes, modified = at, made: born = modified } = (await take?.()) ?? { bytes: null }
      const key = bytes && this.newKey(path)
      made.push({ path, entry: { key, made: born, modified, size: bytes?.byteLength ?? 0 } })
      if (!key) continue
      wrote.add(key)
      await this.bytes.write(key, bytes)
      const back = await this.whole(path, key)
      if (back.byteLength !== bytes.byteLength || back.some((byte, one) => byte !== bytes[one]))
        throw new Error(`${path} did not read back as it was written`)
    }
    return made
  }
  private land(landing: readonly Named[]): void {
    for (const { path, entry } of landing) {
      const there = this.atNow(path)
      if (there && (there.key || entry.key)) throw new Error(`something is at ${path} already`)
      if (there) continue
      this.folders(path, this.world.now())
      this.place(path, entry)
    }
  }
  async remove(path: string, was?: number | Check, beside: readonly string[] = []): Promise<boolean> {
    return this.change(async () => {
      const going = this.under(path, beside)
      const there = this.atNow(path)
      const filled = !there?.key && going.some((one) => one.entry.key)
      if (!there || (was !== undefined && (filled || !(await still(there, was))))) return false
      this.forget(going)
      return true
    })
  }
  async holdsOnly(listing: Listing): Promise<boolean> {
    await this.fresh()
    return !this.trashed.length && [...this.paths.values()].every(({ path, entry }) => inListing(listing, path, entry))
  }
  async removeFolder(path: string, listing: Listing): Promise<boolean> {
    let filled = false
    await this.change(() => {
      const there = this.atNow(path)
      const going = there?.key ? [] : this.under(path)
      filled = !going.every(({ rest, entry }) => !rest || inListing(listing, rest.slice(1), entry))
      if (filled || !going.length) return false
      this.forget(going)
      return true
    })
    return !filled
  }
  async trash(): Promise<InternalTrashed[]> {
    await this.fresh()
    return [...this.trashed]
  }
  async toTrash(
    path: string,
    item: Omit<InternalTrashed, 'held' | 'from'>,
    beside: readonly string[] = [],
    was?: Check,
  ): Promise<boolean> {
    const asRead = async (there: Named | undefined) =>
      there && (was === undefined || (await was(there.entry))) ? there : null
    const { begin, now } = this.ahead(path, asRead)
    const taken = async (wrote: Set<string>) => {
      const there = await now(wrote)
      if (!there) return false
      const going = this.under(path, beside)
      this.forget(going)
      this.trashed.push({ ...item, from: there.path, held: going.map((one) => [one.rest, one.entry]) })
      return true
    }
    return this.change(taken, begin)
  }
  async wordsToTrash(from: string, text: string, item: Omit<InternalTrashed, 'held' | 'from'>): Promise<void> {
    await this.change(async (wrote) => {
      const at = this.world.now()
      const key = this.newKey(from)
      wrote.add(key)
      const size = await this.keep(key, text)
      this.trashed.push({ ...item, from, held: [['', { key, made: at, modified: at, size }]] })
      return true
    })
  }
  async takeIn(item: Omit<InternalTrashed, 'held'>, held: () => Promise<Coming[]>): Promise<void> {
    await this.change(async (wrote) => {
      if (this.trashed.some((one) => one.id === item.id)) return false
      const all = await this.taken(item.from, await held(), wrote)
      this.trashed.push({ ...item, held: all.map(({ path, entry }) => [path.slice(item.from.length), entry]) })
      return true
    })
  }
  async fromTrash(id: string, spots: Spots): Promise<string | null> {
    let to = ''
    const back = await this.change(() => {
      const item = this.trashed.find((one) => one.id === id)
      if (!item) return false
      for (let counter = 1; ; counter += 1) {
        const spot = spots(counter)
        if (!spot) continue
        const held = item.held.map(([rest, entry]) => ({ path: `${spot.path}${rest}`, entry }))
        if ([...spot.clear, ...held.map(({ path }) => path)].some((one) => this.atNow(one))) continue
        this.land(held.sort((a, b) => a.path.length - b.path.length))
        this.trashed = this.trashed.filter((one) => one !== item)
        to = spot.path
        return true
      }
    })
    return back ? to : null
  }
  async purge(id: string): Promise<void> {
    await this.change(() => {
      const left = this.trashed.filter((one) => one.id !== id)
      if (left.length === this.trashed.length) return false
      this.trashed = left
      return true
    })
  }
}
