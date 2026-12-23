import { ChangedSince, type Read, type Was, wasOf } from '@orden/contracts'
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
export interface Coming {
  rest: string
  bytes: (() => Promise<Uint8Array>) | null
}
export interface InternalTrashed extends Trashed {
  held: [string, InternalEntry][]
}
interface Stamped {
  path: string
  dir: boolean
  size: number
  mtime: number
  id: string | null
}
export type InternalChange =
  | ({ kind: 'created' | 'modified' } & Stamped)
  | { kind: 'removed'; path: string; dir: boolean; id: string | null }
  | ({ kind: 'renamed'; from: string } & Stamped)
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
const goneOf = ({ path, entry }: Named): InternalChange => ({
  kind: 'removed',
  path,
  dir: !entry.key,
  id: idOf(entry.key),
})
function folderOf(path: string): string {
  const at = path.lastIndexOf('/')
  return at < 0 ? '' : path.slice(0, at)
}
function isEntry(value: unknown): value is InternalEntry {
  if (typeof value !== 'object' || value === null) return false
  const one = value as Record<string, unknown>
  return (
    (one.key === null || typeof one.key === 'string') &&
    typeof one.made === 'number' &&
    typeof one.modified === 'number' &&
    typeof one.size === 'number'
  )
}
const encoder = new TextEncoder()
const MOST_TRIES = 20
function readIndex(slot: Read): Written | 'torn' | 'foreign' | null {
  if (slot.kind === 'gone') return null
  let value: unknown
  try {
    value = JSON.parse(slot.kind === 'text' ? slot.text : '')
  } catch {
    return 'torn'
  }
  const said = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  if (said.index !== 1 || typeof said.gen !== 'number') return 'foreign'
  if (said.end !== undefined && said.end !== said.gen) return 'torn'
  const paths: Record<string, InternalEntry> = {}
  if (typeof said.paths === 'object' && said.paths !== null) {
    for (const [path, entry] of Object.entries(said.paths)) {
      if (path && isEntry(entry)) paths[path] = entry
    }
  }
  const trash: InternalTrashed[] = []
  if (Array.isArray(said.trash)) {
    for (const one of said.trash as unknown[]) {
      if (typeof one !== 'object' || one === null) continue
      const item = one as Record<string, unknown>
      if (typeof item.id !== 'string' || typeof item.kind !== 'string') continue
      if (typeof item.name !== 'string' || typeof item.from !== 'string') continue
      if (typeof item.trashedAt !== 'number' || !Array.isArray(item.held)) continue
      const held = (item.held as unknown[]).filter(
        (pair): pair is [string, InternalEntry] =>
          Array.isArray(pair) && typeof pair[0] === 'string' && isEntry(pair[1]),
      )
      trash.push({
        id: item.id,
        kind: item.kind,
        name: item.name,
        from: item.from,
        trashedAt: item.trashedAt,
        ...(item.apart === true ? { apart: true } : {}),
        ...(item.arrived === true ? { arrived: true } : {}),
        held,
      })
    }
  }
  return { index: 1, ...(typeof said.id === 'string' ? { id: said.id } : {}), gen: said.gen, paths, trash }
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
  private readonly listeners = new Set<(changes: InternalChange[]) => void>()
  private untold: { at: number; changes: InternalChange[] }[] = []
  private reading: Reading = { kind: 'readable' }
  private news = 1
  private known = 0
  private unsaved = false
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
    if (this.unsaved) throw new ChangedSince(this.name)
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
    const changes = Array.isArray(said.changes) ? (said.changes as InternalChange[]) : []
    if (!changes.length) return
    this.untold.push({ at: this.news, changes })
    void this.fresh().catch(() => undefined)
  }
  async fresh(): Promise<void> {
<<<<<<< HEAD
    const { news } = this
    while (this.known < news && !this.changing) await this.load()
    if (this.changing) return
    const later = this.untold.findIndex((one) => one.at > this.known)
    this.tell(this.untold.splice(0, later < 0 ? Infinity : later).flatMap((one) => one.changes))
=======
    if (this.changing) return
    if (this.reading.kind !== 'current') await this.load()
    this.tell(this.untold.splice(0))
>>>>>>> 63442c4c1b (fix: a kept space looks at what it deletes and tells what it heard only outside a change under way (lxorb/orden-issues#2176))
  }
  heard(listener: (changes: InternalChange[]) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private tell(changes: InternalChange[]) {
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
    change: (wrote: Set<string>) => InternalChange[] | null | Promise<InternalChange[] | null>,
  ): Promise<void> {
    const wrote = new Set<string>()
    let spare: Iterable<string> = wrote
    const landed = async (): Promise<boolean> => {
      const was = await this.slotToWrite()
      const had = this.named()
      const { id, paths, trashed } = this
      this.changing = true
      this.paths = new Map(paths)
      this.trashed = [...trashed]
      let changes: InternalChange[] | null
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
  private retired = false
  private doing = new Set<Promise<unknown>>()
  private async op<T>(run: () => Promise<T>): Promise<T> {
    if (this.retired) throw new Error(`${this.name} has moved or gone`)
    const doing = run()
    this.doing.add(doing)
    try {
      return await doing
    } finally {
      this.doing.delete(doing)
    }
  }
  async retire(): Promise<void> {
    this.retired = true
    while (this.doing.size) await Promise.allSettled([...this.doing])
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
    await this.fresh()
    if (!path) return true
    if (this.atNow(path)) return true
    const inside = `${this.keyOf(path)}/`
    for (const key of this.paths.keys()) if (key.startsWith(inside)) return true
    return false
  }
  async list(): Promise<Named[]> {
    await this.fresh()
    return [...this.paths.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  }
  private under(path: string): (Named & { rest: string; key: string })[] {
    const own = this.keyOf(path)
    const inside = `${own}/`
    const depth = own.split('/').length
    const out: (Named & { rest: string; key: string })[] = []
    for (const [key, one] of this.paths) {
      if (key === own) out.push({ rest: '', key, ...one })
      else if (key.startsWith(inside)) out.push({ rest: restOf(one.path, depth), key, ...one })
    }
    return out
  }
  private forget(going: readonly (Named & { key: string })[]) {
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
  private folders(path: string, at: number, changes: InternalChange[]) {
    const missing: string[] = []
    for (let folder = folderOf(path); folder; folder = folderOf(folder)) {
      const there = this.atNow(folder)
      if (there?.key) throw new Error(`${folder} is a file`)
      if (there) break
      missing.unshift(folder)
    }
    for (const folder of missing) {
      this.paths.set(this.keyOf(folder), {
        path: folder,
        entry: { key: null, made: at, modified: at, size: 0 },
      })
      changes.push({ kind: 'created', path: folder, dir: true, size: 0, mtime: at, id: null })
    }
  }
  async mkdir(path: string): Promise<void> {
    return this.op(async () => {
      if (!path) return
      await this.change(() => {
        const there = this.atNow(path)
        if (there?.key) throw new Error(`${path} is a file`)
        if (there) return null
        const at = this.world.now()
        const changes: InternalChange[] = []
        this.folders(`${path}/-`, at, changes)
        return changes
      })
    })
  }
  async write(path: string, what: string | Uint8Array, was?: number | null | Check): Promise<number | null> {
    let written: number | null = null
    await this.op(async () => {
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
        const changes: InternalChange[] = []
        if (!there) this.folders(path, at, changes)
        const named = { path: there?.path ?? path, entry: { made: at, ...there?.entry, key, modified: at, size } }
        this.paths.set(this.keyOf(path), named)
        changes.push({ kind: there ? 'modified' : 'created', path: named.path, ...toldOf(named.entry) })
        if (there && rewrote === null) this.trashed.push(this.setAside(there, at))
        return changes
      })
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
    return this.op(() =>
      this.change(() => {
        const there = this.paths.get(this.keyOf(path))
        if (!there?.entry.key) throw new Error(`no file at ${path}`)
        const entry = { ...there.entry, modified, made: made ?? there.entry.made }
        this.paths.set(this.keyOf(there.path), { path: there.path, entry })
        return [{ kind: 'modified', path: there.path, ...toldOf(entry) }]
      }),
    )
  }
  async adopt(path: string, what: Uint8Array | null): Promise<void> {
    return this.op(async () => {
      await this.fresh()
      this.unsaved = true
      const there = this.atNow(path)
      const at = this.world.now()
      if (!what) {
        if (there?.key) throw new Error(`${path} is a file`)
        if (!there) this.folders(`${path}/-`, at, [])
        return
      }
      if (there && !there.key) throw new Error(`${path} is a folder`)
      const key = there?.key ?? this.newKey(path)
      await this.bytes.write(key, what)
      this.folders(path, at, [])
      this.paths.set(this.keyOf(path), {
        path: there ? this.spelled(path) : path,
        entry: { key, made: there?.made ?? at, modified: at, size: what.byteLength },
      })
    })
  }
  save(): Promise<void> {
    return this.op(async () => {
      await this.change(() => [])
      this.unsaved = false
    })
  }
  private newKey(path: string): string {
    return `${this.world.key()}${endingOf(path)}`
  }
  private async ended(path: string, entry: InternalEntry, wrote: Set<string>): Promise<InternalEntry> {
    if (!entry.key || endingOf(entry.key) === endingOf(path)) return entry
    const bytes = await this.bytes.read(entry.key)
    if (!bytes) throw new Error(`${path} cannot be read`)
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
    return this.op(async () => {
      if (from === to) return
      await this.change(async (wrote) => {
        if (!this.free(from, to)) throw new Error(`something is at ${to} already`)
        const moving = ['', ...beside]
          .filter((end) => !end || this.free(`${from}${end}`, `${to}${end}`))
          .flatMap((end) => this.under(`${from}${end}`).map((one) => ({ ...one, to: `${to}${end}${one.rest}` })))
        if (!this.under(from).length) throw new Error(`nothing is at ${from}`)
        const landed: Named[] = []
        for (const one of moving) landed.push({ path: one.to, entry: await this.ended(one.to, one.entry, wrote) })
        const changes: InternalChange[] = []
        this.folders(to, this.world.now(), changes)
        this.forget(moving)
        for (const [at, { path, entry }] of landed.entries()) {
          const was = moving[at]
          this.paths.set(this.keyOf(path), { path, entry })
          if (was && !was.rest) changes.push({ kind: 'renamed', from: was.path, path, ...toldOf(entry) })
        }
        return changes
      })
    })
  }
  async copy(from: string, to: string, beside: readonly string[] = []): Promise<void> {
    return this.op(async () => {
      await this.change(async (wrote) => {
        if (!this.free(from, to)) throw new Error(`something is at ${to} already`)
        const coming = ['', ...beside]
          .filter((end) => !end || !this.atNow(`${to}${end}`))
          .flatMap((end) => this.under(`${from}${end}`).map((one) => ({ ...one, rest: `${end}${one.rest}` })))
          .map(({ rest, path, entry: { key } }): Coming => ({
            rest,
            bytes: key === null ? null : this.whole(path, key),
          }))
        if (!coming.length) throw new Error(`nothing is at ${from}`)
        return this.landed(to, await this.written(to, coming, wrote))
      })
    })
  }
  async bring(to: string, coming: readonly Coming[]): Promise<void> {
    return this.op(() =>
      this.change(async (wrote) => {
        const taken = coming.find(({ rest }) => this.atNow(`${to}${rest}`))
        if (taken) throw new Error(`something is at ${to}${taken.rest} already`)
        return this.landed(to, await this.written(to, coming, wrote))
      }),
    )
  }
  private whole(path: string, key: string) {
    return async () => {
      const bytes = await this.bytes.read(key)
      if (!bytes) throw new Error(`${path} cannot be read`)
      return bytes
    }
  }
  private async written(to: string, coming: readonly Coming[], wrote: Set<string>): Promise<Named[]> {
    const at = this.world.now()
    const made: Named[] = []
    for (const { rest, bytes } of coming) {
      const path = `${to}${rest}`
      const what = await bytes?.()
      const key = what ? this.newKey(path) : null
      made.push({ path, entry: { key, made: at, modified: at, size: what?.byteLength ?? 0 } })
      if (!key || !what) continue
      wrote.add(key)
      await this.bytes.write(key, what)
    }
    return made
  }
  private landed(to: string, made: readonly Named[]): InternalChange[] {
    const changes: InternalChange[] = []
    this.folders(to, this.world.now(), changes)
    for (const { path, entry } of made) {
      this.paths.set(this.keyOf(path), { path, entry })
      changes.push({ kind: 'created', path, ...toldOf(entry) })
    }
    return changes
  }
  async remove(path: string, was?: number | Check, beside: readonly string[] = []): Promise<boolean> {
    return this.op(async () => {
      let removed = false
      await this.change(async () => {
        removed = false
        const going = this.under(path)
        const inside = going.some((one) => one.rest && one.entry.key)
        if (!going.length || (was !== undefined && (inside || !(await still(this.atNow(path), was))))) return null
        removed = true
        const top = going.find((one) => !one.rest)
        const beyond = beside.flatMap((end) => this.under(`${path}${end}`))
        going.push(...beyond)
        this.forget(going)
        return top ? [top, ...beyond].map(goneOf) : [{ kind: 'removed', path, dir: true, id: null }]
      })
      return removed
    })
  }
  async removeFolder(path: string, empty: boolean): Promise<boolean> {
    return this.op(async () => {
      let filled = false
      await this.change(() => {
        const going = this.under(path)
        const top = going.find((one) => !one.rest)
        const file = !!top?.entry.key
        if (file && !empty) throw new Error(`${path} is not a folder`)
        filled = !file && empty && going.some((one) => one.rest)
        if (file || filled || !going.length) return null
        this.forget(going)
        return [{ kind: 'removed', path: top?.path ?? path, dir: true, id: null }]
      })
      return !filled
    })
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
    return this.op(async () => {
      let taken = false
      await this.change(async () => {
        taken = false
        const going = this.under(path)
        const top = going.find((one) => one.rest === '')
        if (!top || (was && !(await was(top.entry)))) return null
        const beyond = beside.flatMap((end) =>
          this.under(`${path}${end}`).map((one) => ({ ...one, rest: `${end}${one.rest}` })),
        )
        going.push(...beyond)
        this.forget(going)
        this.trashed.push({
          ...item,
          from: top.path,
          held: going.map((one) => [one.rest, one.entry]),
        })
        taken = true
        return [top, ...beyond].map(goneOf)
      })
      return taken
    })
  }
  async wordsToTrash(from: string, text: string, item: Omit<InternalTrashed, 'held' | 'from'>) {
    return this.op(() =>
      this.change(async (wrote) => {
        const at = this.world.now()
        const key = this.newKey(from)
        wrote.add(key)
        const size = await this.keep(key, text)
        this.trashed.push({ ...item, from, held: [['', { key, made: at, modified: at, size }]] })
        return []
      }),
    )
  }
  async fromTrash(id: string, to: string): Promise<void> {
    return this.op(async () => {
      await this.change(() => {
        const item = this.trashed.find((one) => one.id === id)
        if (!item) throw new Error('nothing to restore')
        for (const [rest] of item.held) {
          if (this.atNow(`${to}${rest}`)) throw new Error(`something is at ${to}${rest} already`)
        }
        const at = this.world.now()
        const changes: InternalChange[] = []
        this.folders(to, at, changes)
        for (const [rest, entry] of [...item.held].sort((a, b) => a[0].length - b[0].length)) {
          const path = `${to}${rest}`
          this.paths.set(this.keyOf(path), { path, entry })
          if (!rest.startsWith('/')) changes.push({ kind: 'created', path, ...toldOf(entry) })
        }
        this.trashed = this.trashed.filter((one) => one !== item)
        return changes
      })
    })
  }
  async purge(id: string): Promise<void> {
    return this.op(() =>
      this.change(() => {
        const left = this.trashed.filter((one) => one.id !== id)
        if (left.length === this.trashed.length) return null
        this.trashed = left
        return []
      }),
    )
  }
}
function restOf(path: string, depth: number): string {
  return `/${path.split('/').slice(depth).join('/')}`
}
