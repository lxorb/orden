import type { ScannedNote } from '@orden/scan/note'
import { foldName, isCanvasTarget, isChatTarget, isPagesTarget, paperOf } from '@orden/markdown/links'
import { nameOf, noteName, pathKeyAs } from '../../platform/src/api'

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
export function carried(was: string, now: string): (path: string) => string | null {
  const paper = isPagesTarget(was) && isPagesTarget(now) ? paperOf(was) : null
  return (path) => {
    if (path === was) return now
    if (path.startsWith(`${was}/`)) return `${now}${path.slice(was.length)}`
    return path === paper ? paperOf(now) : null
  }
}
type Carry = (path: string) => string | null
interface Kind<Item> {
  pathOf: (item: Item) => string
  at: (item: Item, path: string) => Item
  same: (one: Item, other: Item) => boolean
  list: (items: Item[]) => readonly Item[]
}
const NOTES: Kind<ScannedNote> = {
  pathOf: (note) => note.path,
  at: (note, path) => ({ ...note, path, name: noteName(path) }),
  same: (one, other) =>
    (isCanvasTarget(one.path) || isPagesTarget(one.path)) && JSON.stringify(one) === JSON.stringify(other),
  list: (notes) => notes,
}
const FILES: Kind<string> = {
  pathOf: (path) => path,
  at: (_, path) => path,
  same: () => true,
  list: (files) => files.sort(),
}
class Shelf<Item> {
  private listed: readonly Item[] | null = null
  private readonly held = new Map<string, { item: Item; at: number }>()
  constructor(
    private readonly keyOf: (path: string) => string,
    private readonly kind: Kind<Item>,
  ) {}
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
    this.held.set(key, { item: same ? known.item : item, at })
    if (!same) this.listed = null
  }
  carry(to: Carry, until = Infinity): void {
    const going = [...this.held].filter(
      ([, { item, at }]) => at <= until && to(this.kind.pathOf(item)) !== this.kind.pathOf(item),
    )
    for (const [key] of going) this.held.delete(key)
    for (const [, { item, at }] of going) {
      const now = to(this.kind.pathOf(item))
      if (now !== null && !this.get(now)) this.held.set(this.keyOf(now), { item: this.kind.at(item, now), at })
    }
    if (going.length) this.listed = null
  }
}
export interface Found {
  notes?: readonly ScannedNote[]
  files?: readonly string[]
  gone?: readonly string[]
  away?: readonly string[]
}
const covers = (about: string, path: string): boolean => about === '' || carried(about, about)(path) !== null
export class Told {
  readonly notes: Shelf<ScannedNote>
  readonly files: Shelf<string>
  private away: readonly string[] = []
  private now = 0
  moved = 0
  private readonly asked = new Map<number, string>()
  private moves: { at: number; places: readonly string[] }[] = []
  constructor(keyOf: (path: string) => string) {
    this.notes = new Shelf(keyOf, NOTES)
    this.files = new Shelf(keyOf, FILES)
  }
  leadsAway(path: string): boolean {
    return this.away.some((one) => covers(one, path))
  }
  knows(path: string): boolean {
    if ([...this.asked.values()].some((one) => covers(one, path) || covers(path, one))) return false
    return [...this.notes.list().map((note) => note.path), ...this.files.list()].some((one) => covers(path, one))
  }
  carry(was: string, now: string | null): void {
    if (now !== null) this.moved++
    const there = carried(was, now ?? was)
    const to = (path: string) => (there(path) === null ? path : now && there(path))
    this.now++
    if (this.asked.size) this.moves.push({ at: this.now, places: now === null ? [was] : [was, now] })
    this.away = this.away.filter((path) => to(path) === path)
    this.notes.carry(to)
    this.files.carry(to)
  }
  say({ notes = [], files = [], gone = [], away = [] }: Found, at = ++this.now): void {
    const places = this.moves.flatMap((one) => (one.at > at ? one.places : []))
    const stands = (path: string) => !places.some((one) => covers(one, path))
    const lost = new Set(gone.filter(stands))
    if (lost.size)
      for (const shelf of [this.notes, this.files]) shelf.carry((path) => (lost.has(path) ? null : path), at)
    for (const path of away.filter(stands)) {
      this.away = [...this.away, path]
      for (const shelf of [this.notes, this.files]) shelf.carry((one) => (covers(path, one) ? null : one))
    }
    for (const note of notes) if (stands(note.path) && !this.leadsAway(note.path)) this.notes.put(note, at)
    for (const path of files) if (path && !isChatTarget(path) && stands(path)) this.files.put(path, at)
  }
  ask(about: string): (found: Found | null) => void {
    const at = ++this.now
    this.asked.set(at, about)
    return (found) => {
      this.asked.delete(at)
      if (found) {
        this.away = this.away.filter((one) => one !== about)
        this.say(found, at)
      }
      if (!this.asked.size) this.moves = []
    }
  }
}
