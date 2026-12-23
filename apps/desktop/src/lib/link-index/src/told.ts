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
interface Kind<Item> {
  pathOf: (item: Item) => string
  at: (item: Item, path: string) => Item
  list: (items: Item[]) => readonly Item[]
}
const NOTES: Kind<ScannedNote> = {
  pathOf: (note) => note.path,
  at: (note, path) => ({ ...note, path, name: noteName(path) }),
  list: (notes) => notes,
}
const FILES: Kind<string> = { pathOf: (path) => path, at: (_, path) => path, list: (files) => files.sort() }
type KeyOf = (path: string) => string
class Shelf<Item> {
  private listed: readonly Item[] | null = null
  constructor(
    private readonly keyOf: KeyOf,
    private readonly kind: Kind<Item>,
    private readonly held = new Map<string, Item>(),
  ) {}
  copy(): Shelf<Item> {
    const copy = new Shelf(this.keyOf, this.kind, new Map(this.held))
    copy.listed = this.listed
    return copy
  }
  list(): readonly Item[] {
    return (this.listed ??= this.kind.list([...this.held.values()]))
  }
  get(path: string): Item | undefined {
    return this.held.get(this.keyOf(path))
  }
  put(item: Item): void {
    this.held.set(this.keyOf(this.kind.pathOf(item)), item)
    this.listed = null
  }
  carry(to: (path: string) => string | null): void {
    const were = [...this.held].map(([key, item]) => ({ key, item, was: this.kind.pathOf(item) }))
    const staying = new Set(were.filter(({ was }) => to(was) === was).map(({ key }) => key))
    if (staying.size === were.length) return
    this.held.clear()
    for (const { key, item, was } of were) {
      const now = to(was)
      if (now === was) this.held.set(key, item)
      else if (now !== null && !staying.has(this.keyOf(now))) this.held.set(this.keyOf(now), this.kind.at(item, now))
    }
    this.listed = null
  }
}
export class Held {
  constructor(
    keyOf: KeyOf,
    readonly notes = new Shelf(keyOf, NOTES),
    readonly files = new Shelf(keyOf, FILES),
    public away: readonly string[] = [],
  ) {}
  copy(keyOf: KeyOf): Held {
    return new Held(keyOf, this.notes.copy(), this.files.copy(), this.away)
  }
  leadsAway(path: string): boolean {
    return this.away.some((one) => path === one || path.startsWith(`${one}/`))
  }
  carry(to: (path: string) => string | null): void {
    this.away = this.away.flatMap((path) => to(path) ?? [])
    this.notes.carry(to)
    this.files.carry(to)
  }
}
export type Change = (held: Held) => void
export interface Found {
  notes?: readonly ScannedNote[]
  files?: readonly string[]
  away?: readonly string[]
}
export const found =
  ({ notes = [], files = [], away = [] }: Found): Change =>
  (held) => {
    held.away = [...new Set([...held.away, ...away])]
    for (const note of notes) {
      const plane = isCanvasTarget(note.path) || isPagesTarget(note.path)
      const known = plane && JSON.stringify(held.notes.get(note.path)) === JSON.stringify(note)
      if (!known && !held.leadsAway(note.path)) held.notes.put(note)
    }
    for (const path of files) if (path && !isChatTarget(path) && !held.files.get(path)) held.files.put(path)
  }
export const gone = (path: string): Change => {
  const inside = carried(path, path)
  return (held) => held.carry((one) => (inside(one) === null ? one : null))
}
export const moved = (was: string, now: string): Change => {
  const carry = carried(was, now)
  return (held) => held.carry((path) => carry(path) ?? path)
}
export const ledAway =
  (path: string): Change =>
  (held) => {
    gone(path)(held)
    held.away = [...held.away, path]
  }
export class Told {
  held: Held
  private settled: Held
  private readonly said: { change: Change | null; answered: boolean }[] = []
  constructor(private readonly keyOf: KeyOf) {
    this.held = this.settled = new Held(keyOf)
  }
  say(change: Change): void {
    if (this.said.length) this.said.push({ change, answered: true })
    change(this.held)
  }
  ask(): (change: Change | null) => void {
    const word: (typeof this.said)[number] = { change: null, answered: false }
    if (!this.said.length) this.held = this.settled.copy(this.keyOf)
    this.said.push(word)
    return (change) => {
      Object.assign(word, { change, answered: true })
      while (this.said[0]?.answered) this.said.shift()?.change?.(this.settled)
      if (!this.said.length) this.held = this.settled
      else if (change) {
        this.held = this.settled.copy(this.keyOf)
        for (const one of this.said) one.change?.(this.held)
      }
    }
  }
}
