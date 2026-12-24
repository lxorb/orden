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
class Held implements SearchNote {
  private lowered: string | null = null
  private lines: readonly number[] | null = null
  constructor(
    readonly path: string,
    readonly relative: string,
    readonly name: string,
    readonly body: string,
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
function noteOf(base: string, row: FileRow): Held {
  const relative = row.path.slice(base === '/' ? 1 : base.length + 1)
  return new Held(row.path, relative, relative.split('/').pop() ?? relative, unmarked(row.content))
}
class Space {
  private root: string | null = null
  private order: string[] = []
  private held = new Map<string, Held>()
  private whole = false
  private listing = 0
  private characters = 0
  private dropped = 0
  private read = 0
  private now = 0
  private reading = 0
  private readonly heard = new Map<string, { at: number; there: boolean }>()
  warmth(): Warmth {
    return {
      notes: this.held.size,
      of: this.order.length,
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
    await this.walk(base)
    this.settle()
  }
  async each(root: string, visit: (note: Held) => boolean): Promise<void> {
    const base = normalise(root)
    try {
      if (this.root !== base || !this.whole) {
        await this.walk(base, visit)
        return
      }
      for (const path of [...this.order]) {
        const note = this.held.get(path) ?? (await this.fetch(base, path))
        if (note && !visit(note)) return
      }
    } finally {
      this.settle()
    }
  }
  async rewritten(path: string): Promise<void> {
    const base = this.root
    if (base === null || !searched(base, path)) return
    this.gone(path)
    this.place(path)
    this.hear(path, true)
    if (this.whole) await this.fetch(base, path)
  }
  gone(path: string): void {
    this.hear(path, false)
    const at = this.at(path)
    if (this.order[at] === path) this.order.splice(at, 1)
    const note = this.held.get(path)
    if (!note) return
    this.held.delete(path)
    this.characters -= note.chars
  }
  forget(root: string | null): void {
    this.root = root === null ? null : normalise(root)
    this.order = []
    this.listing += 1
    this.held.clear()
    this.whole = false
    this.characters = 0
    this.dropped = 0
    this.read = 0
  }
  private hear(path: string, there: boolean): void {
    if (this.reading) this.heard.set(path, { at: ++this.now, there })
  }
  private async asked<Told>(ask: (stands: (path: string) => boolean) => Promise<Told>): Promise<Told> {
    const { now: at, listing } = this
    this.reading++
    try {
      return await ask((path) => this.listing === listing && (this.heard.get(path)?.at ?? 0) <= at)
    } finally {
      if (!--this.reading) this.heard.clear()
    }
  }
  private async walk(base: string, visit?: (note: Held) => boolean): Promise<void> {
    if (this.root !== base) this.forget(base)
    await this.asked((stands) => this.walked(base, stands, visit))
  }
  private async walked(
    base: string,
    stands: (path: string) => boolean,
    visit?: (note: Held) => boolean,
  ): Promise<void> {
    const mine = this.listing
    const { words } = rowsAt(base)
    const paths = (await words.paths(base)).filter((path) => searched(base, path))
    if (this.listing === mine) {
      const since = [...this.heard].flatMap(([path, { there }]) => (there && !stands(path) ? [path] : []))
      const listed = new Set([...paths.filter(stands), ...since])
      this.order = [...listed].sort()
      for (const path of this.held.keys()) if (!listed.has(path)) this.held.delete(path)
    }
    for (let at = 0; at < paths.length; at += READ_AT_ONCE) {
      const chunk = paths.slice(at, at + READ_AT_ONCE)
      const rows = await words.between(chunk[0] ?? '', chunk.at(-1) ?? '')
      const ours = this.listing === mine
      if (!ours && !visit) return
      this.read += rows.length
      for (const row of rows) {
        if (!searched(base, row.path)) continue
        const note = noteOf(base, row)
        if (stands(row.path)) this.keep(note)
        if (visit && !visit(note)) return
      }
      await breathe()
    }
    if (this.listing === mine) this.whole = true
  }
  private keep(note: Held): void {
    this.characters += note.chars - (this.held.get(note.path)?.chars ?? 0)
    this.held.set(note.path, note)
  }
  private fetch(base: string, path: string): Promise<Held | null> {
    return this.asked(async (stands) => {
      this.read += 1
      const row = await rowsAt(path).at(path)
      const note = row && 'content' in row ? noteOf(base, row) : null
      if (stands(path)) {
        if (note) this.keep(note)
        else this.gone(path)
      }
      return note
    })
  }
  private at(path: string): number {
    let low = 0
    let high = this.order.length
    while (low < high) {
      const middle = (low + high) >> 1
      if ((this.order[middle] ?? '') < path) low = middle + 1
      else high = middle
    }
    return low
  }
  private place(path: string): void {
    const at = this.at(path)
    if (this.order[at] !== path) this.order.splice(at, 0, path)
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
