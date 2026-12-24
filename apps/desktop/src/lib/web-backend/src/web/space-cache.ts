import { lineStarts } from '@orden/scan/search/lines'
import { fold } from '@orden/markdown/words'
import type { SearchNote } from '@orden/scan/search/match'
import type { Warmth } from '@orden/scan/search/warmth'
import { hiddenUnder, isMarkdownPath, normalise, under, breathe } from '../../../platform/src/api'
import { type FileRow, rowsAt, unmarked } from './store'

function searched(base: string, path: string): boolean {
  return under(base, path) && isMarkdownPath(path) && !hiddenUnder(base, path)
}
const CAP = 24_000_000
let cap = CAP
export function holdAtMost(characters: number): void {
  cap = characters
}
const READ_AT_ONCE = 256
type Turns = ReadonlyMap<string, string>
class Held implements SearchNote {
  private lowered: string | null = null
  private lines: readonly number[] | null = null
  constructor(
    readonly path: string,
    readonly relative: string,
    readonly name: string,
    readonly body: string,
    readonly turn: string,
  ) {}
  readonly folded = (): string => (this.lowered ??= fold(this.body))
  readonly starts = (): readonly number[] => (this.lines ??= lineStarts(this.body))
  get chars(): number {
    return this.body.length + (this.lowered?.length ?? 0)
  }
  get folds(): number {
    return this.lowered?.length ?? 0
  }
  release(): void {
    this.lowered = null
    this.lines = null
  }
}
function noteOf(base: string, row: FileRow, turn: string): Held {
  const relative = row.path.slice(base === '/' ? 1 : base.length + 1)
  return new Held(row.path, relative, relative.split('/').pop() ?? relative, unmarked(row.content), turn)
}
class Space {
  private root: string | null = null
  private version: unknown
  private turns: Turns = new Map()
  private held = new Map<string, Held>()
  private whole = false
  private characters = 0
  private dropped = 0
  private read = 0
  warmth(): Warmth {
    return {
      notes: this.held.size,
      of: this.turns.size,
      characters: this.characters,
      cap,
      dropped: this.dropped,
      read: this.read,
      warm: this.whole,
    }
  }
  async fill(root: string): Promise<void> {
    const base = normalise(root)
    if (this.root === base && this.whole) return
    await this.each(base, () => this.root === base)
  }
  async each(root: string, visit: (note: Held) => boolean): Promise<void> {
    const base = normalise(root)
    try {
      const turns = await this.listed(base)
      if ((await this.visited(base, turns, visit)) && this.turns === turns) this.whole = true
    } finally {
      this.settle()
    }
  }
  forget(root: string | null): void {
    this.root = root
    this.version = undefined
    this.turns = new Map()
    this.held.clear()
    this.whole = false
    this.characters = 0
    this.dropped = 0
    this.read = 0
  }
  private async listed(base: string): Promise<Turns> {
    const rows = rowsAt(base)
    const version = await rows.version()
    const known = () => this.root === base && version !== undefined && this.version === version
    if (known()) return this.turns
    const stats = (await rows.stats(base)).filter(({ path }) => searched(base, path))
    if (known()) return this.turns
    if (this.root !== base) this.forget(base)
    this.version = version
    this.turns = new Map(stats.map(({ path, turn = '' }) => [path, turn]))
    for (const path of this.held.keys()) if (!this.turns.has(path)) this.held.delete(path)
    return this.turns
  }
  private async visited(base: string, turns: Turns, visit: (note: Held) => boolean): Promise<boolean> {
    const paths = [...turns.keys()]
    const heldAt = (at: number) => {
      const note = this.held.get(paths[at] ?? '')
      return note && note.turn === turns.get(note.path) ? note : null
    }
    for (let at = 0; at < paths.length;) {
      const held = heldAt(at)
      if (held) {
        if (!visit(held)) return false
        at += 1
        continue
      }
      const from = at
      while (at < paths.length && at < from + READ_AT_ONCE && !heldAt(at)) at += 1
      const rows = await rowsAt(base).words.at(paths.slice(from, at))
      this.read += rows.length
      for (const row of rows) {
        const turn = turns.get(row.path)
        if (turn === undefined) continue
        const note = noteOf(base, row, turn)
        if (this.turns === turns) this.held.set(row.path, note)
        if (!visit(note)) return false
      }
      await breathe()
    }
    return true
  }
  private settle(): void {
    let held = 0
    for (const note of this.held.values()) held += note.chars
    this.characters = held
    if (held <= cap) return
    const biggest = [...this.held.values()].sort((one, other) => other.chars - one.chars)
    for (const note of biggest) {
      if (this.characters <= cap) return
      this.characters -= note.folds
      note.release()
    }
    for (const note of biggest) {
      if (this.characters <= cap) break
      this.held.delete(note.path)
      this.characters -= note.chars
      this.dropped += 1
    }
  }
}
export const space = new Space()
