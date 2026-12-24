import { type Read, type Was, wasOf } from '@orden/contracts'
import type { SpaceChange } from '../../../crate/src/api'
import { stands } from '../../../platform/src/api'
import { nameKey } from '@orden/sync-core'
import type { Trashed } from '../web/store'

export interface InternalEntry {
  key: string | null
  made: number
  modified: number
  size: number
}
interface Named {
  path: string
  entry: InternalEntry
}
interface Under extends Named {
  key: string
  rest: string
  top: boolean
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
type Channel = ReturnType<NonNullable<InternalWorld['channel']>>
export interface InternalBytes {
  readText(key: string): Promise<string | null>
  read(key: string, piece?: Piece): Promise<Uint8Array | null>
  write(key: string, bytes: Uint8Array): Promise<void>
  rewrite(from: string, key: string, text: string): Promise<number | null>
  remove(key: string): Promise<void>
  slot(at: 0 | 1): Promise<Read>
  writeSlot(at: 0 | 1, text: string, was: Was): Promise<boolean>
  where(key: string): string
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
  channel?(name: string, heard: (message: unknown) => void): { post(message: unknown): void; close(): void }
}
interface Written {
  index: 1
  id?: string
  gen: number
  paths: Record<string, InternalEntry>
  trash: InternalTrashed[]
  end?: number
}
export const idOf = (key: string | null): string | null => key?.replace(/~.*$/, '') ?? null
const endingOf = (path: string) => /[^/](\.[a-z0-9]{1,8})$/i.exec(path)?.[1]?.toLowerCase() ?? ''
const rekeyed = (key: string, mark: string, path: string) => `${idOf(key) ?? key}~${mark}${endingOf(path)}`
const toldOf = ({ key, size, modified }: InternalEntry) => ({ dir: !key, size, mtime: modified, id: idOf(key) })
export const movedChange = (one: SpaceChange, at: (path: string) => string): SpaceChange =>
  one.kind === 'renamed' ? { ...one, path: at(one.path), from: at(one.from) } : { ...one, path: at(one.path) }
const goneOf = ({ path, entry }: Named): SpaceChange => ({
  kind: 'removed',
  path,
  dir: !entry.key,
  id: idOf(entry.key),
})
export function parentsOf(rel: string): string[] {
  const out: string[] = []
  for (let at = rel.lastIndexOf('/'); at > 0; at = rel.lastIndexOf('/', at - 1)) {
    out.push(rel.slice(0, at))
  }
  return out
}
const encoder = new TextEncoder()
const MOST_TRIES = 20
function readIndex(slot: Read): Written | 'torn' | 'foreign' | null {
  if (slot.kind === 'gone') return null
  let said: Partial<Written> | null
  try {
    said = JSON.parse(slot.kind === 'text' ? slot.text : '') as Partial<Written> | null
  } catch {
    return 'torn'
  }
  if (said?.index !== 1 || typeof said.gen !== 'number') return 'foreign'
  if (said.end !== undefined && said.end !== said.gen) return 'torn'
  return { ...said, index: 1, gen: said.gen, paths: said.paths ?? {}, trash: said.trash ?? [] }
}
export class InternalFolder {
  private paths = new Map<string, Named>()
  private trashed: InternalTrashed[] = []
  private id: string | undefined
  private gen = 0
  private into: 0 | 1 = 0
  private last: Promise<unknown> = Promise.resolve()
  private changing = false
  private readonly loose = new Set<string>()
  private readonly listeners = new Set<(changes: SpaceChange[]) => void>()
  private untold: { at: number; changes: SpaceChange[] }[] = []
  private reading: Reading = { kind: 'readable' }
  private news = 1
  private known = 0
  private retired = false
  private readonly readers = new Set<(now: Reading) => void>()
  private readonly channel: Channel | null
  private constructor(
    readonly name: string,
    readonly bytes: InternalBytes,
    private readonly world: InternalWorld,
  ) {
    this.channel =
      world.channel?.(`orden:internal:${name}`, (message) => {
        this.fromAnother(message)
      }) ?? null
  }
  static async open(name: string, bytes: InternalBytes, world: InternalWorld): Promise<InternalFolder> {
    const folder = new InternalFolder(name, bytes, world)
    await folder.fresh().catch(() => undefined)
    return folder
  }
  keyOf(path: string): string {
    return this.world.foldsCase ? nameKey(path) : path.normalize('NFC')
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
  private heardOf(gen: number) {
    if (gen > this.gen) this.news += 1
  }
  private async load() {
    const { paths, news } = this
    const read = await Promise.all([this.bytes.slot(0), this.bytes.slot(1)]).then(
      (slots) => slots.map(readIndex),
      (error: unknown) => {
        if (this.paths !== paths) return null
        this.become({ kind: 'unreadable', why: String(error) })
        throw error
      },
    )
    if (!read || this.paths !== paths) return
    const [a = null, b = null] = read.map((slot) => (slot === 'torn' || slot === 'foreign' ? null : slot))
    if (read.includes('foreign') || (!a && !b && read.includes('torn'))) {
      this.become({ kind: 'unreadable', why: 'its index is not one this build can read' })
      stands(read.includes('foreign'), 'a kept space has an index this build can read')
      throw new Error(`the index of ${this.name} cannot be read`)
    }
    const first = a && (!b || a.gen >= b.gen)
    const newest = first ? a : b
    this.paths = new Map()
    this.id = newest?.id
    this.gen = newest?.gen ?? 0
    this.into = first ? 1 : 0
    for (const [path, entry] of Object.entries(newest?.paths ?? {})) {
      this.paths.set(this.keyOf(path), { path, entry })
    }
    this.trashed = newest?.trash ?? []
    this.known = news
    this.become({ kind: 'readable' })
  }
  private fromAnother(message: unknown) {
    if (typeof message !== 'object' || message === null) return
    const said = message as { gen?: unknown; changes?: unknown }
    if (typeof said.gen !== 'number') return
    this.heardOf(said.gen)
    const changes = Array.isArray(said.changes) ? (said.changes as SpaceChange[]) : []
    if (!changes.length) return
    this.untold.push({ at: this.news, changes })
    void this.fresh().catch(() => undefined)
  }
  async fresh(): Promise<void> {
    const { news } = this
    while (this.known < news && !this.changing) await this.load()
    if (this.changing) return
    const later = this.untold.findIndex((one) => one.at > this.known)
    this.tell(this.untold.splice(0, later < 0 ? Infinity : later).flatMap((one) => one.changes))
  }
  heard(listener: (changes: SpaceChange[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private tell(changes: SpaceChange[]) {
    if (!changes.length) return
    for (const listener of [...this.listeners]) listener(changes)
  }
  private named(): Set<string> {
    const entries = [...this.paths.values(), ...this.trashed.flatMap((one) => one.held.map(([, entry]) => ({ entry })))]
    return new Set(entries.flatMap(({ entry }) => entry.key ?? []))
  }
  private async slotToWrite(): Promise<Was> {
    for (;;) {
      await this.fresh()
      const slot = await this.bytes.slot(this.into)
      const index = readIndex(slot)
      const gen = index === 'foreign' ? Infinity : index === 'torn' ? 0 : (index?.gen ?? 0)
      if (gen <= this.gen) return wasOf(slot)
      this.heardOf(gen)
    }
  }
  private async change(
    change: (wrote: Set<string>) => SpaceChange[] | null | Promise<SpaceChange[] | null>,
  ): Promise<boolean> {
    if (this.retired) throw new Error(`${this.name} has moved or gone`)
    let changed = false
    const wrote = new Set<string>()
    let spare: Iterable<string> = wrote
    const landed = async (): Promise<boolean> => {
      const was = await this.slotToWrite()
      const had = this.named()
      const { id, paths, trashed } = this
      this.changing = true
      this.paths = new Map(paths)
      this.trashed = [...trashed]
      let changes: SpaceChange[] | null
      let done = false
      try {
        changes = await change(wrote)
        if (changes) spare = []
        for (const key of wrote) this.loose.add(key)
        done = !changes || (await this.persist(was))
        spare = wrote
      } finally {
        this.changing = false
        if (!done) {
          Object.assign(this, { id, paths: new Map(paths), trashed })
          this.heardOf(Infinity)
        }
      }
      changed = changes !== null
      if (done && changes) {
        spare = [...had, ...this.loose]
        this.loose.clear()
        this.channel?.post({ gen: this.gen, changes })
        this.untold.push({ at: this.news, changes })
      }
      return done
    }
    const run = async () => {
      try {
        for (let tries = 1; !(await landed()); tries += 1) {
          if (tries === MOST_TRIES) throw new Error(`the index of ${this.name} changes each time it is written`)
        }
      } finally {
        const named = this.named()
        for (const key of spare) if (!named.has(key)) await this.bytes.remove(key).catch(() => this.loose.add(key))
        if (this.untold.length) await this.fresh().catch(() => undefined)
      }
    }
    const turn = this.last.then(() => this.world.exclusive?.(`orden:internal:${this.name}`, run) ?? run())
    this.last = turn.catch(() => undefined)
    await turn
    return changed
  }
  private async persist(was: Was): Promise<boolean> {
    const gen = this.gen + 1
    const written: Written = {
      index: 1,
      ...(this.id === undefined ? {} : { id: this.id }),
      gen,
      paths: Object.fromEntries([...this.paths.values()].map(({ path, entry }) => [path, entry])),
      trash: this.trashed,
      end: gen,
    }
    if (!(await this.bytes.writeSlot(this.into, JSON.stringify(written), was))) return false
    this.gen = gen
    this.into = this.into === 0 ? 1 : 0
    return true
  }
  async retire(): Promise<void> {
    this.retired = true
    await this.last
    this.close()
  }
  close() {
    this.channel?.close()
    this.listeners.clear()
    this.readers.clear()
  }
  async identity(): Promise<string | null> {
    await this.fresh()
    if (this.id === undefined) {
      await this.change(() => {
        if (this.id !== undefined) return null
        this.id = this.world.key()
        return []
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
      const depth = own.split('/').length
      return [...this.paths].flatMap(([key, { path, entry }]) => {
        if (key !== own && !key.startsWith(`${own}/`)) return []
        const below = path.split('/').slice(depth)
        return { path, entry, key, rest: [end, ...below].join('/'), top: !below.length }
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
      await this.change(async () => {
        await this.load()
        return null
      })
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
  private folders(path: string, at: number): SpaceChange[] {
    const changes: SpaceChange[] = []
    for (const folder of parentsOf(path)) {
      const there = this.atNow(folder)
      if (there?.key) throw new Error(`${folder} is a file`)
      if (there) break
      const entry = { key: null, made: at, modified: at, size: 0 }
      this.paths.set(this.keyOf(folder), { path: folder, entry })
      changes.unshift({ kind: 'created', path: folder, ...toldOf(entry) })
    }
    return changes
  }
  async mkdir(path: string): Promise<void> {
    await this.change(() => {
      const made = this.folders(`${path}/-`, this.world.now())
      return made.length ? made : null
    })
  }
  async write(path: string, what: string | Uint8Array, was?: number | null | Check): Promise<number | null> {
    let written: number | null = null
    await this.change(async (wrote) => {
      written = null
      const there = this.paths.get(this.keyOf(path))
      if (was !== undefined && !(await still(there?.entry ?? null, was))) return null
      if (there && !there.entry.key) throw new Error(`${path} is a folder`)
      const at = Math.max(this.world.now(), (there?.entry.modified ?? 0) + 1)
      const from = there?.entry.key
      const key = from ? rekeyed(from, this.world.key(), path) : this.newKey(path)
      wrote.add(key)
      const rewrote = from && typeof what === 'string' ? await this.bytes.rewrite(from, key, what) : undefined
      const size = rewrote ?? (await this.keep(key, what))
      written = at
      const changes = this.folders(path, at)
      const named = { path: there?.path ?? path, entry: { made: at, ...there?.entry, key, modified: at, size } }
      this.paths.set(this.keyOf(path), named)
      changes.push({ kind: there ? 'modified' : 'created', path: named.path, ...toldOf(named.entry) })
      if (there && rewrote === null) this.trashed.push(this.setAside(there, at))
      return changes
    })
    return written
  }
  private setAside({ path, entry }: Named, trashedAt: number): InternalTrashed {
    const name = path.slice(path.lastIndexOf('/') + 1)
    const id = `internal-${this.world.key()}`
    return { id, kind: 'note', name, from: path, trashedAt, apart: true, held: [['', entry]] }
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
      const entry = { ...there.entry, modified, made: made ?? there.entry.made }
      this.paths.set(this.keyOf(path), { path: there.path, entry })
      return [{ kind: 'modified', path: there.path, ...toldOf(entry) }]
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
  async move(from: string, to: string, beside: readonly string[] = []): Promise<void> {
    if (from === to) return
    await this.change(async (wrote) => {
      if (!this.free(from, to)) throw new Error(`something is at ${to} already`)
      if (!this.atNow(from)) throw new Error(`nothing is at ${from}`)
      const moving = this.under(
        from,
        beside.filter((end) => this.free(`${from}${end}`, `${to}${end}`)),
      )
      const landed: (Named & { was: Under })[] = []
      for (const was of moving) {
        const path = `${to}${was.rest}`
        landed.push({ path, entry: await this.ended(path, was.entry, wrote), was })
      }
      const changes = this.folders(to, this.world.now())
      this.forget(moving)
      for (const { path, entry, was } of landed) {
        this.paths.set(this.keyOf(path), { path, entry })
        if (was.top) changes.push({ kind: 'renamed', from: was.path, path, ...toldOf(entry) })
      }
      return changes
    })
  }
  async copy(from: string, to: string, beside: readonly string[] = []): Promise<void> {
    await this.change((wrote) => {
      if (!this.free(from, to)) throw new Error(`something is at ${to} already`)
      if (!this.atNow(from)) throw new Error(`nothing is at ${from}`)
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
  private async brought(to: string, coming: readonly Coming[], wrote: Set<string>): Promise<SpaceChange[]> {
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
    return this.land(made)
  }
  private land(landing: readonly Named[]): SpaceChange[] {
    return landing.flatMap(({ path, entry }) => {
      const there = this.atNow(path)
      if (there && (there.key || entry.key)) throw new Error(`something is at ${path} already`)
      if (there) return []
      const changes = this.folders(path, this.world.now())
      this.paths.set(this.keyOf(path), { path, entry })
      return [...changes, { kind: 'created', path, ...toldOf(entry) }]
    })
  }
  async remove(path: string, was?: number | Check, beside: readonly string[] = []): Promise<boolean> {
    return this.change(async () => {
      const going = this.under(path, beside)
      const there = this.atNow(path)
      const filled = !there?.key && going.some((one) => one.entry.key)
      if (!there || (was !== undefined && (filled || !(await still(there, was))))) return null
      this.forget(going)
      return going.filter((one) => one.top).map(goneOf)
    })
  }
  async removeFolder(path: string, empty: boolean): Promise<boolean> {
    let filled = false
    await this.change(() => {
      const there = this.atNow(path)
      if (there?.key && !empty) throw new Error(`${path} is not a folder`)
      const going = there?.key ? [] : this.under(path)
      filled = empty && going.length > 1
      if (filled || !going.length) return null
      this.forget(going)
      return going.filter((one) => one.top).map(goneOf)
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
    return this.change(async () => {
      const there = this.atNow(path)
      if (!there || (was && !(await was(there)))) return null
      const going = this.under(path, beside)
      const from = this.spelled(path)
      this.forget(going)
      this.trashed.push({ ...item, from, held: going.map((one) => [one.rest, one.entry]) })
      return going.filter((one) => one.top).map(goneOf)
    })
  }
  async wordsToTrash(from: string, text: string, item: Omit<InternalTrashed, 'held' | 'from'>): Promise<void> {
    await this.change(async (wrote) => {
      const at = this.world.now()
      const key = this.newKey(from)
      wrote.add(key)
      const size = await this.keep(key, text)
      this.trashed.push({ ...item, from, held: [['', { key, made: at, modified: at, size }]] })
      return []
    })
  }
  async fromTrash(id: string, to: string): Promise<void> {
    await this.change(() => {
      const item = this.trashed.find((one) => one.id === id)
      if (!item) throw new Error('nothing to restore')
      if (this.atNow(to)) throw new Error(`something is at ${to} already`)
      const held = item.held.map(([rest, entry]) => ({ path: `${to}${rest}`, entry }))
      const changes = this.land(held.sort((a, b) => a.path.length - b.path.length))
      this.trashed = this.trashed.filter((one) => one !== item)
      return changes.filter((one) => !one.path.startsWith(`${to}/`))
    })
  }
  async purge(id: string): Promise<void> {
    await this.change(() => {
      const left = this.trashed.filter((one) => one.id !== id)
      if (left.length === this.trashed.length) return null
      this.trashed = left
      return []
    })
  }
}
