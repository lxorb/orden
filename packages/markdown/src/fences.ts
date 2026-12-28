import { isHeading } from './lead'
import { columnsOf, opensTable } from './table-row'

const FENCE = /^ {0,3}(`{3,}(?![^\n]*`)|~{3,})[ \t]*(\S*)/
function couldBeFence(line: string): boolean {
  let at = 0
  while (at < 3 && line[at] === ' ') at++
  const mark = line[at]
  return mark === '`' || mark === '~'
}
export function fenceMark(line: string): string | null {
  if (!couldBeFence(line)) return null
  return FENCE.exec(line)?.[1] ?? null
}
export function closesFence(line: string, mark: string): boolean {
  if (!couldBeFence(line)) return false
  const found = FENCE.exec(line)
  if (!found) return false
  const run = found[1] ?? ''
  if (!run.startsWith(mark.charAt(0)) || run.length < mark.length) return false
  return /^ {0,3}(?:`+|~+)[ \t]*\r?$/.test(line) || fenceName(line) !== null
}
export function fenceName(line: string): string | null {
  if (!couldBeFence(line)) return null
  return /^ {0,3}(?:`{3,}|~{3,})[ \t]+\^([A-Za-z0-9-]+)[ \t]*\r?$/.exec(line)?.[1] ?? null
}
export function closingTicks(line: string, from: number, length: number): number {
  const run = new RegExp(`(?<!\`)\`{${length}}(?!\`)`, 'g')
  run.lastIndex = from
  return run.exec(line)?.index ?? -1
}
interface Closers {
  last: readonly number[]
  end: number
}
export interface Below {
  arriving: boolean
  last(close: string): number
  lines(from: number): Iterable<string>
  leftOpen(holder: object | undefined, mark: string, from: number, closers?: Closers): boolean
}
export function belowIn(text: string, arriving = false): Below {
  const found = new Map<string, number>()
  const known = new WeakMap<object, Map<string, Closers>>()
  const top = {}
  return {
    arriving,
    last(close) {
      const at = found.get(close) ?? text.lastIndexOf(close)
      found.set(close, at)
      return at
    },
    *lines(from) {
      for (let at = from; at < text.length;) {
        const next = text.indexOf('\n', at)
        const end = next === -1 ? text.length : next
        yield text.slice(at, end)
        at = end + 1
      }
    },
    leftOpen(holder = top, mark, from, closers) {
      const kinds = known.get(holder) ?? new Map<string, Closers>()
      if (closers) known.set(holder, kinds.set(mark.charAt(0), closers))
      const found = kinds.get(mark.charAt(0))
      return found !== undefined && from <= found.end && (found.last[mark.length] ?? -1) < from
    },
  }
}
export const WORDS = 0
export const CODE = 1
export const OPENS = 2
export const HELD = 3
export type CodeLine = typeof WORDS | typeof CODE | typeof OPENS | typeof HELD
type Container = { quote: true } | { quote: false; width: number; ordered: boolean }
type Leaf = null | 'paragraph' | 'indented' | 'raw' | { mark: string }
interface Maths {
  depth: number
  outside: boolean
  lines: number
}
const MARKER = /^([-*+]|(\d{1,9})[.)])( *)([^\n]?)/
export const BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const NEST_DEEPEST = 100
function expanded(raw: string): string {
  const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
  if (!line.includes('\t')) return line
  let out = ''
  let column = 0
  let before = ''
  for (const one of line) {
    const wide = one === '\t' ? 4 - (column % 4) : one.length
    out += one !== '\t' ? one : before === '>' ? ' ' : ' '.repeat(wide)
    before = one
    column += wide
  }
  return out
}
function spacesAt(line: string, at: number): number {
  let over = 0
  while (line.charAt(at + over) === ' ') over++
  return over
}
export const MATHS_MARK = /^ {0,3}\$\$(?:[ \t]+\^[A-Za-z0-9-]+)?[ \t]*$/
const RAW_OPEN = /^ {0,3}<(?:pre|script|style)(?:[\s>]|$)/i
const RAW_CLOSE = /<\/(?:pre|script|style)>/i
function itemAt(text: string, begins: (ordered: boolean) => boolean): { width: number; ordered: boolean } | null {
  const found = MARKER.exec(text)
  if (!found) return null
  const [, mark = '', number, spaces = '', next = ''] = found
  const ordered = number !== undefined
  if (spaces === '' && next !== '') return null
  if ((next === '' || (ordered && number !== '1')) && !begins(ordered)) return null
  return { width: mark.length + (next === '' || spaces.length > 4 ? 1 : spaces.length), ordered }
}
export function opensBlock(raw: string, inList: (ordered: boolean) => boolean): boolean {
  const rest = expanded(raw)
  const indent = spacesAt(rest, 0)
  if (indent > 3) return false
  const text = rest.slice(indent)
  return (
    text.startsWith('>') ||
    fenceMark(rest) !== null ||
    isHeading(rest) ||
    BREAK.test(rest) ||
    RAW_OPEN.test(rest) ||
    text.startsWith('<!--') ||
    itemAt(text, inList) !== null
  )
}
export class CodeBlocks {
  private containers: Container[] = []
  private leaf: Leaf = null
  private maths: Maths[] = []
  private rest = ''
  private kept = 0
  private outside = false
  formula = 0
  joined = false
  table = false
  private named: string | null = null
  copy(): CodeBlocks {
    const copy = new CodeBlocks()
    copy.containers = [...this.containers]
    copy.leaf = this.leaf
    copy.rest = this.rest
    copy.table = this.table
    copy.maths = this.maths.map((one) => ({ ...one }))
    return copy
  }
  get standing(): string {
    return JSON.stringify([
      this.containers,
      this.leaf,
      this.leaf === 'paragraph' && (this.table || columnsOf(this.rest)),
      this.maths.map((one) => [one.depth, one.outside, one.lines > 0]),
    ])
  }
  get raw(): boolean {
    return this.leaf === 'raw'
  }
  get inFormula(): boolean {
    return this.maths.length > 0
  }
  get closedName(): string | null {
    return this.named
  }
  get closingLine(): string | null {
    const under = this.containers.map((one) => (one.quote ? '> ' : ' '.repeat(one.width)))
    return this.fence && under.join('') + this.fence
  }
  get quoted(): boolean {
    return this.containers.some((container) => container.quote)
  }
  get listWidth(): number {
    let width = 0
    for (const container of this.containers) {
      if (container.quote) break
      width += container.width
    }
    return width
  }
  get fence(): string | null {
    return this.leaf !== null && typeof this.leaf === 'object' ? this.leaf.mark : null
  }
  line(raw: string, below: Below, at: number): CodeLine {
    const line = expanded(raw)
    this.formula = 0
    const above = this.rest
    const kind = this.read(line, (mark) => this.closes(mark, below, at))
    this.table = this.joined && (this.table || opensTable(above, this.rest))
    this.maths = this.maths.filter((one) => (one.outside ? this.outside : one.depth <= this.kept))
    for (const [at, one] of this.maths.entries()) {
      const rest = line.slice(this.entered(line, one.depth).at)
      if (++one.lines > 1 && MATHS_MARK.test(rest)) {
        this.formula = one.lines
        this.containers.length = one.depth
        this.maths.length = at
        this.leaf = null
        return kind
      }
    }
    if (kind === WORDS && MATHS_MARK.test(this.rest))
      this.maths.push({ depth: this.containers.length, outside: this.outside, lines: 0 })
    return kind
  }
  private entered(line: string, most: number): { at: number; matched: number } {
    let at = 0
    let matched = 0
    for (const container of this.containers.slice(0, most)) {
      const indent = spacesAt(line, at)
      if (container.quote) {
        if (indent > 3 || line.charAt(at + indent) !== '>') break
        at += indent + 1
        if (line.charAt(at) === ' ') at++
      } else if (line.slice(at).trim() === '') {
        at = line.length
      } else if (indent >= container.width) {
        at += container.width
      } else {
        break
      }
      matched++
    }
    return { at, matched }
  }
  private closes(mark: string, below: Below, from: number): boolean {
    const holder = this.containers.at(-1)
    const least = mark.slice(0, 3)
    if ((!below.arriving && below.last(least) < from) || below.leftOpen(holder, mark, from)) return false
    const last: number[] = []
    let start = from
    let end = Infinity
    for (const raw of below.lines(from)) {
      const line = expanded(raw)
      const { at, matched } = this.entered(line, this.containers.length)
      if (matched < this.containers.length) {
        end = start
        break
      }
      const rest = line.slice(at)
      const run = closesFence(rest, least) ? (fenceMark(rest)?.length ?? 0) : 0
      if (run >= mark.length) return true
      last.fill(start, 0, run + 1)
      while (last.length <= run) last.push(start)
      start += raw.length + 1
    }
    if (below.arriving && end === Infinity) return true
    return !below.leftOpen(holder, mark, from, { last, end })
  }
  private read(line: string, closes: (mark: string) => boolean): CodeLine {
    this.named = null
    const { at, matched } = this.entered(line, this.containers.length)
    const rest = line.slice(at)
    this.rest = rest
    this.kept = matched
    this.joined = false
    this.outside = false
    if (matched < this.containers.length) {
      if (this.leaf === 'paragraph' && rest.trim() !== '' && !opensBlock(rest, (ordered) => this.holds(ordered))) {
        this.outside = this.containers.slice(matched).some((one) => one.quote)
        if (!this.outside) this.kept = this.containers.length
        this.joined = true
        return WORDS
      }
      this.containers.length = matched
      this.leaf = null
    }
    if (this.leaf === 'raw') {
      if (RAW_CLOSE.test(rest)) this.leaf = null
      return HELD
    }
    if (this.leaf !== null && typeof this.leaf === 'object') {
      if (closesFence(rest, this.leaf.mark)) {
        this.leaf = null
        this.named = fenceName(rest)
      }
      return CODE
    }
    if (this.leaf === 'indented') {
      if (rest.trim() === '' || spacesAt(rest, 0) >= 4) return CODE
      this.leaf = null
    }
    return this.open(rest, closes)
  }
  private holds(ordered: boolean): boolean {
    return this.containers.some((one) => !one.quote && one.ordered === ordered)
  }
  private open(start: string, closes: (mark: string) => boolean): CodeLine {
    let rest = start
    while (this.containers.length < NEST_DEEPEST) {
      const indent = spacesAt(rest, 0)
      if (indent > 3) break
      const text = rest.slice(indent)
      if (text.startsWith('>')) {
        this.containers.push({ quote: true })
        this.leaf = null
        rest = text.slice(text.charAt(1) === ' ' ? 2 : 1)
        continue
      }
      if (BREAK.test(rest)) break
      const found = itemAt(text, (ordered) => this.leaf !== 'paragraph' || this.holds(ordered))
      if (!found) break
      const { width, ordered } = found
      this.containers.push({ quote: false, width: indent + width, ordered })
      this.leaf = null
      rest = text.length > width ? text.slice(width) : ''
    }
    this.rest = rest
    if (rest.trim() === '') {
      this.leaf = null
      return WORDS
    }
    const within = this.leaf === 'paragraph'
    if (spacesAt(rest, 0) >= 4) {
      this.joined = within && !this.table
      if (this.joined) return WORDS
      this.leaf = 'indented'
      return CODE
    }
    if (RAW_OPEN.test(rest)) {
      this.leaf = RAW_CLOSE.test(rest) ? null : 'raw'
      return HELD
    }
    const mark = fenceMark(rest)
    if (mark !== null && closes(mark)) {
      this.leaf = { mark }
      return OPENS
    }
    this.leaf = isHeading(rest) || BREAK.test(rest) ? null : 'paragraph'
    this.joined = within && this.leaf !== null && mark === null
    return WORDS
  }
}
