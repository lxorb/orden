import { lineStarts } from '@orden/scan/search/lines'
import { fold } from '@orden/markdown/words'
import type { SearchNote } from '@orden/scan/search/match'
import type { Ended } from '@orden/scan/search/query'
import type { Warmth } from '@orden/scan/search/warmth'
import { hiddenUnder, isMarkdownPath, paced, under } from '../../../platform/src/api'
import { AT_ONCE, type FileRow, type Reads, type StatRow } from './reads'
import type { ReadRows } from './scan'

function searched(base: string, path: string): boolean {
  return under(base, path) && isMarkdownPath(path) && !hiddenUnder(base, path)
}
const CAP = 24_000_000
let cap = CAP
export function holdAtMost(characters: number): void {
  cap = characters
}
const READ_AT_ONCE = 256
type Listed = ReadonlyMap<string, StatRow>
type Visit = (note: Held) => boolean
class Held implements SearchNote {
  private lowered: string | null = null
  private lines: readonly number[] | null = null
  readonly path: string
  readonly relative: string
  readonly name: string
  readonly body: string
  constructor(
    base: string,
    readonly row: FileRow,
    readonly turn: string | undefined,
  ) {
    this.path = row.path
    this.relative = row.path.slice(base === '/' ? 1 : base.length + 1)
    this.name = this.relative.split('/').pop() ?? this.relative
    this.body = row.content
  }
  readonly folded = (): string => (this.lowered ??= fold(this.body))
  readonly starts = (): readonly number[] => (this.lines ??= lineStarts(this.body))
  get chars(): number {
    return this.body.length + (this.lowered?.length ?? 0)
  }
  release(): void {
    this.lowered = null
    this.lines = null
  }
}
interface Coming {
  turn: string | undefined
  read: Promise<ReadonlyMap<string, Held>>
}
class Space {
  version: unknown
  there: Listed = new Map()
  whole = false
  characters = 0
  used = 0
  readonly held = new Map<string, Held>()
  readonly coming = new Map<string, Coming>()
  constructor(readonly base: string) {}
  letGo(path: string): void {
    this.characters -= this.held.get(path)?.chars ?? 0
    this.held.delete(path)
  }
}
class Spaces {
  private readonly all = new Map<string, Space>()
  private front = new Space('')
  private turns = 0
  private read = 0
  warmth(): Warmth {
    const { held, there, characters, whole } = this.front
    return {
      notes: held.size,
      of: there.size,
      characters,
      cap,
      dropped: whole ? there.size - held.size : 0,
      read: this.read,
      warm: whole,
    }
  }
  async fill(reads: Reads, base: string): Promise<void> {
    const one = this.turnTo(base)
    await this.walked(one, reads, ({ path }) => this.front === one && one.held.has(path))
    if (this.front === one) one.whole = true
  }
  reader(reads: Reads, base: string): ReadRows {
    const above = [...this.all.values()].find((one) => under(one.base, base))
    const one = this.all.get(base) ?? above ?? this.of(base)
    return async (asked) => (await this.notes(one, reads, asked)).map(({ row }) => row)
  }
  each(reads: Reads, base: string, visit: Visit): Promise<Ended> {
    return this.walked(this.turnTo(base), reads, visit)
  }
  forget(): void {
    this.all.clear()
    this.front = new Space('')
    this.read = 0
  }
  private of(base: string): Space {
    const one = this.all.get(base) ?? new Space(base)
    this.all.set(base, one)
    return one
  }
  private turnTo(base: string): Space {
    this.front = this.of(base)
    this.front.used = this.turns += 1
    return this.front
  }
  private async walked(one: Space, reads: Reads, visit: Visit): Promise<Ended> {
    const there = await this.listed(one, reads)
    const ended = await this.visited(one, reads, there, visit)
    if (ended && one.there === there) one.whole = true
    return ended ?? 'whole'
  }
  private async notes(one: Space, reads: Reads, rows: readonly StatRow[]): Promise<Held[]> {
    const known = new Map<string, Held | Coming>()
    for (const { path, turn } of rows) {
      const found = [one.held.get(path), one.coming.get(path)].find((some) => some && some.turn === turn)
      if (found) known.set(path, found)
    }
    const asked = rows.filter(({ path }) => !known.has(path))
    const read = this.fetched(one, reads, asked)
    for (const { path, turn } of asked) one.coming.set(path, { turn, read })
    const come = async ({ path }: StatRow) => {
      const found = known.get(path)
      return found instanceof Held ? found : (await (found?.read ?? read)).get(path)
    }
    return (await Promise.all(rows.map(come))).filter((note) => note !== undefined)
  }
  private async fetched(one: Space, reads: Reads, asked: readonly StatRow[]): Promise<ReadonlyMap<string, Held>> {
    const found = new Map<string, Held>()
    const turns = new Map(asked.map(({ path, turn }) => [path, turn]))
    try {
      for await (const row of paced(asked.length ? await reads.words.at([...turns.keys()]) : [])) {
        const note = new Held(one.base, row, turns.get(row.path))
        found.set(row.path, note)
        if (!searched(one.base, row.path)) continue
        this.read += 1
        this.hold(one, note)
      }
      return found
    } finally {
      for (const { path, turn } of asked) if (one.coming.get(path)?.turn === turn) one.coming.delete(path)
    }
  }
  private async listed(one: Space, reads: Reads): Promise<Listed> {
    const version = await reads.version()
    const known = () => version !== undefined && one.version === version
    if (known()) return one.there
    const stats = (await reads.stats(one.base)).filter(({ path }) => searched(one.base, path))
    if (known()) return one.there
    one.version = version
    one.there = new Map(stats.map((row) => [row.path, row]))
    for (const path of one.held.keys()) if (!one.there.has(path)) one.letGo(path)
    return one.there
  }
  private async visited(one: Space, reads: Reads, there: Listed, visit: Visit): Promise<Ended | null> {
    let ended: Ended = 'whole'
    let asked: StatRow[] = []
    let size = 0
    const readAsked = async () => {
      const notes = await this.notes(one, reads, asked)
      if (notes.length < asked.length) ended = 'unread'
      asked = []
      size = 0
      for await (const note of paced(notes)) {
        if (!this.shown(one, note, visit)) return false
      }
      return true
    }
    for await (const [path, row] of paced(there)) {
      const note = one.held.get(path)
      const held = note?.turn === row.turn ? note : undefined
      const more = row.size ?? 0
      const full = size + more > AT_ONCE || asked.length === READ_AT_ONCE
      if (asked.length && (held || full) && !(await readAsked())) return null
      if (!held) {
        asked.push(row)
        size += more
      } else if (!this.shown(one, held, visit)) return null
    }
    return (await readAsked()) ? ended : null
  }
  private shown(one: Space, note: Held, visit: Visit): boolean {
    const was = note.chars
    const goes = visit(note)
    if (one.held.get(note.path) !== note) return goes
    one.characters += note.chars - was
    if (this.characters() <= cap) return goes
    one.characters -= note.chars - note.body.length
    note.release()
    return goes
  }
  private hold(one: Space, note: Held): void {
    one.letGo(note.path)
    if (this.all.get(one.base) !== one) return
    if (this.roomFor(one, note.chars)) {
      one.held.set(note.path, note)
      one.characters += note.chars
    } else if (one !== this.front) this.all.delete(one.base)
  }
  private characters(): number {
    let sum = 0
    for (const one of this.all.values()) sum += one.characters
    return sum
  }
  private roomFor(one: Space, more: number): boolean {
    while (this.characters() + more > cap) {
      const [least = one] = [...this.all.values()].sort((a, b) => a.used - b.used)
      if (least.used >= one.used) return false
      this.all.delete(least.base)
    }
    return true
  }
}
export const space = new Spaces()
