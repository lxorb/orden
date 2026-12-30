import type { ScannedNote } from '@orden/scan/note'
import { foldName, holderOf, isChatTarget, isPagesTarget, paperOf } from '@orden/markdown/links'
import { andAbove, nameOf, noteName, pathKey, pathKeyAs } from '../../platform/src/api'

interface FilesNamed {
  whole: ReadonlyMap<string, readonly string[]>
  last: ReadonlyMap<string, readonly string[]>
  keyed: ReadonlyMap<string, readonly string[]>
}
const byFiles = new WeakMap<readonly string[], FilesNamed>()
export function grouped<Item>(items: readonly Item[], keysOf: (item: Item) => Iterable<string>): Map<string, Item[]> {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    for (const key of keysOf(item)) {
      const held = groups.get(key)
      if (held) held.push(item)
      else groups.set(key, [item])
    }
  }
  return groups
}
export function filesByName(files: readonly string[]): FilesNamed {
  const known = byFiles.get(files)
  if (known) return known
  const named = {
    whole: grouped(files, (path) => [foldName(path)]),
    last: grouped(files, (path) => [foldName(nameOf(path))]),
    keyed: grouped(files, (path) => [pathKeyAs(path, true)]),
  }
  byFiles.set(files, named)
  return named
}
export interface Shift {
  was: string
  now: string
}
export function carried(shifts: readonly Shift[]): Carry {
  const to = new Map<string | null, string | null>()
  for (const { was, now } of shifts) if (isPagesTarget(was) && isPagesTarget(now)) to.set(paperOf(was), paperOf(now))
  for (const { was, now } of shifts) to.set(was, now)
  return (path) => {
    const top = andAbove(path).find((one) => to.has(one))
    return top === undefined ? null : `${to.get(top)}${path.slice(top.length)}`
  }
}
type Carry = (path: string) => string | null
export interface Stamp {
  size: number
  mtime: number
  ctime: number
  mark?: string
  guess?: true
}
const keysInOrder = (_: string, value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([one], [other]) => (one < other ? -1 : 1)))
    : value
const canonical = (value: unknown): string => JSON.stringify(value, keysInOrder)
const sameStamp = (held: Stamp | null | undefined, { mark, ...read }: Stamp): boolean =>
  !read.guess && canonical({ ...held, mark: undefined }) === canonical(read) && (!mark || held?.mark === mark)
const wordsOfNote = (one: ScannedNote): string => canonical({ ...one, stamp: null, front: null, tasks: null })
interface Kind<Item> {
  pathOf: (item: Item) => string
  at: (item: Item, path: string) => Item
  same: (one: Item, other: Item) => boolean
  onto: (there: Item, item: Item) => Item
  list: (items: Item[]) => readonly Item[]
}
const NOTES: Kind<ScannedNote> = {
  pathOf: (note) => note.path,
  at: (note, path) => ({ ...note, path, name: noteName(path) }),
  same: (held, read) => (!read.stamp || sameStamp(held.stamp, read.stamp)) && wordsOfNote(held) === wordsOfNote(read),
  onto: (there, { stamp }) =>
    stamp && there.stamp ? { ...there, stamp: { ...there.stamp, ctime: stamp.ctime } } : there,
  list: (notes) => notes,
}
const FILES: Kind<string> = {
  pathOf: (path) => path,
  at: (_, path) => path,
  same: (one, other) => one === other,
  onto: (there) => there,
  list: (files) => files.sort(),
}
class Shelf<Item> {
  private listed: readonly Item[] | null = null
  private readonly held = new Map<string, { item: Item; at: number }>()
  private readonly lying = new Map<string, Set<string>>()
  constructor(
    private readonly keyOf: (path: string) => string,
    private readonly kind: Kind<Item>,
  ) {}
  private lies(key: string, one: { item: Item } | undefined, there: boolean): void {
    if (!one) return
    const [, ...over] = above(this.kind.pathOf(one.item))
    for (const about of over) {
      const under = this.lying.get(about) ?? new Set()
      if (there) this.lying.set(about, under.add(key))
      else if (under.delete(key) && !under.size) this.lying.delete(about)
    }
  }
  private hold(key: string, one: { item: Item; at: number }): void {
    const was = this.held.get(key)
    this.held.set(key, one)
    if (was && this.kind.pathOf(was.item) === this.kind.pathOf(one.item)) return
    this.lies(key, was, false)
    this.lies(key, one, true)
  }
  holdsUnder(about: string): boolean {
    return this.lying.has(about)
  }
  list(): readonly Item[] {
    return (this.listed ??= this.kind.list(Array.from(this.held.values(), (one) => one.item)))
  }
  get(path: string): Item | undefined {
    return this.held.get(this.keyOf(path))?.item
  }
  put(item: Item, at: number): void {
    const key = this.keyOf(this.kind.pathOf(item))
    const known = this.held.get(key)
    if (known && known.at > at) return
    const same = known !== undefined && this.kind.same(known.item, item)
    this.hold(key, { item: same ? known.item : item, at })
    if (!same) this.listed = null
  }
  carry(places: readonly string[], to: Carry, until = Infinity): void {
    const near = new Set(places.flatMap((one) => [this.keyOf(one), ...(this.lying.get(one) ?? [])]))
    const going = [...near].flatMap((key) => {
      const one = this.held.get(key)
      const path = one && this.kind.pathOf(one.item)
      return one && path !== undefined && one.at <= until && to(path) !== path ? [[key, one] as const] : []
    })
    for (const [key, one] of going) {
      this.held.delete(key)
      this.lies(key, one, false)
    }
    for (const [, { item, at }] of going) {
      const now = to(this.kind.pathOf(item))
      if (now === null) continue
      const there = this.held.get(this.keyOf(now))
      const put = there ? { ...there, item: this.kind.onto(there.item, item) } : { item: this.kind.at(item, now), at }
      this.hold(this.keyOf(now), put)
    }
    if (going.length) this.listed = null
  }
}
export interface Found {
  notes?: readonly ScannedNote[]
  files?: readonly string[]
  gone?: readonly string[]
  away?: readonly string[]
  first?: () => void
}
const above = (path: string): string[] => [...andAbove(path), holderOf(path) ?? path, '']
const covers = (about: string, path: string): boolean => above(path).includes(about)
export class Told {
  readonly notes: Shelf<ScannedNote>
  readonly files: Shelf<string>
  private readonly away = new Set<string>()
  private now = 0
  moved = 0
  private readonly asked = new Map<number, string>()
  private readonly touched = new Map<string, number>()
  private readonly shifted = new Map<string, number>()
  readonly keyOf = (path: string): string => pathKey(path, this.root ?? undefined)
  read = false
  catching: { now: Promise<void>; next: Promise<void> | null } | null = null
  landing: Promise<void> = Promise.resolve()
  shown: () => void = () => undefined
  readonly arriving = new Set<Promise<void>>()
  constructor(readonly root: string | null) {
    this.notes = new Shelf(this.keyOf, NOTES)
    this.files = new Shelf(this.keyOf, FILES)
  }
  under(root: string): Told {
    const made = new Told(root)
    made.say({ notes: this.notes.list(), files: this.files.list(), away: [...this.away] })
    made.read = this.read
    return made
  }
  arrive(about: string, ask: () => Promise<Found | null>): Promise<void> {
    const run = this.answered(about, ask)
    this.arriving.add(run)
    const landed = () => void this.arriving.delete(run)
    run.then(landed, landed)
    return run
  }
  private async answered(about: string, ask: () => Promise<Found | null>): Promise<void> {
    const answer = this.ask(about)
    let found: Found | null = null
    try {
      found = await ask()
    } finally {
      answer(found)
      this.shown()
    }
  }
  awayBut(listed: readonly { path: string }[]): string[] {
    const real = new Set(this.away.size ? listed.flatMap(({ path }) => above(path)) : [])
    return [...this.away].filter((path) => !real.has(path))
  }
  leadsAway(path: string): boolean {
    return above(path).some((one) => this.away.has(one))
  }
  knows(path: string): boolean {
    if ([...this.asked.values()].some((one) => covers(one, path) || covers(path, one))) return false
    if (this.notes.get(path)?.path === path || this.files.get(path) === path) return true
    return this.notes.holdsUnder(path) || this.files.holdsUnder(path)
  }
  private touch(places: Iterable<string>, at: number, among = this.touched): void {
    if (this.asked.size) for (const one of places) among.set(one, Math.max(at, among.get(one) ?? 0))
  }
  private stands(path: string, at: number, among = this.touched): boolean {
    return !above(path).some((one) => (among.get(one) ?? 0) > at)
  }
  private forgetAway(under: (path: string) => boolean): void {
    for (const one of this.away) if (under(one)) this.away.delete(one)
  }
  carry(was: string, now: string | null): void {
    if (now !== null) this.moved++
    const there = carried([{ was, now: now ?? was }])
    const to = (path: string) => (there(path) === null ? path : now && there(path))
    const places = now === null ? [was] : [was, now]
    this.touch(places, ++this.now)
    this.touch(places, this.now, this.shifted)
    this.forgetAway((path) => to(path) !== path)
    this.notes.carry([was], to)
    this.files.carry([was], to)
  }
  say({ notes = [], files = [], gone = [], away = [] }: Found, at = ++this.now): void {
    const stands = (path: string) => this.stands(path, at)
    const lost = new Set(gone.filter((path) => this.stands(path, at, this.shifted)))
    const led = away.filter(stands)
    this.touch([...lost, ...led], at)
    for (const path of led) this.away.add(path)
    if (lost.size)
      for (const shelf of [this.notes, this.files]) shelf.carry([...lost], (path) => (lost.has(path) ? null : path), at)
    if (led.length)
      for (const shelf of [this.notes, this.files]) shelf.carry(led, (path) => (this.leadsAway(path) ? null : path))
    for (const note of notes) if (stands(note.path) && !this.leadsAway(note.path)) this.notes.put(note, at)
    for (const path of files)
      if (path && !isChatTarget(path) && stands(path) && !this.leadsAway(path)) this.files.put(path, at)
  }
  ask(about: string): (found: Found | null) => void {
    const at = ++this.now
    this.asked.set(at, about)
    return (found) => {
      this.asked.delete(at)
      if (found) {
        this.forgetAway(
          (path) => this.stands(path, at) && (path === about || (found.away !== undefined && covers(about, path))),
        )
        if (this.stands(about, at)) found.first?.()
        if (about) this.touch([about], at)
        this.say(found, at)
      }
      if (this.asked.size) return
      this.touched.clear()
      this.shifted.clear()
    }
  }
}
