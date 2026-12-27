import { type Below, belowIn, CODE, CodeBlocks, type CodeLine, closingTicks, HELD, OPENS, WORDS } from './fences'
import { frontMatterBlock } from './front-matter'
import { holdersEnd } from './lead'

const COMMENTS = [
  { open: '<!--', close: '-->' },
  { open: '%%', close: '%%' },
] as const
export const WIDTHS_NOTE = /[ \t]*<!--[ \t]*orden:widths\b([^>]*?)-->/g
export function keptWidths(text: string, columns: number): (number | null)[] | null {
  for (const [, said = ''] of text.matchAll(WIDTHS_NOTE)) {
    const parts = said.split(',').map((part) => part.trim())
    const widths = parts.map((part) => (/^[1-9]\d{1,3}$/.test(part) ? Number(part) : null))
    const understood = parts.every((part, at) => widths[at] !== null || part === '-')
    if (parts.length === columns && understood && widths.some((one) => one !== null)) return widths
  }
  return null
}
type Next = (said: string, from: number) => number
function nextIn(text: string): Next {
  const known: Record<string, { from: number; at: number }> = {}
  return (said, from) => {
    const had = known[said]
    if (had && from >= had.from && (had.at === -1 || from <= had.at)) return had.at
    const at = text.indexOf(said, from)
    known[said] = { from, at }
    return at
  }
}
function widthsNoteEnd(line: string, from: number, next: Next): number {
  const end = next('-->', from)
  return end !== -1 && /^[ \t]*orden:widths\b/.test(line.slice(from, end)) ? end + 3 : -1
}
function opening(next: Next, at: number): { from: number; to: number; close: string } | null {
  let found: { from: number; to: number; close: string } | null = null
  for (const comment of COMMENTS) {
    const from = next(comment.open, at)
    if (from === -1 || (found && from >= found.from)) continue
    found = { from, to: from + comment.open.length, close: comment.close }
  }
  return found
}
export function stripLine(
  line: string,
  inside: string | null,
  keepsWidths = false,
  cut?: (shown: number, length: number) => void,
  closedBelow: (close: string) => boolean = () => false,
): { text: string; inside: string | null } {
  let out = ''
  let at = 0
  let open = inside
  let opened = 0
  const next = nextIn(line)
  const holders = holdersEnd(line)
  const row = keepsWidths && /^\s*\|/.test(line)
  while (at < line.length) {
    if (open) {
      const end = next(open, at)
      if (end === -1) break
      at = end + open.length
      open = null
      cut?.(out.length, at - opened)
      continue
    }
    if (line[at] === '\\') {
      out += line.slice(at, at + 2)
      at += 2
      continue
    }
    if (line[at] === '`') {
      const marks = /^`+/.exec(line.slice(at))?.[0] ?? '`'
      const close = closingTicks(line, at + marks.length, marks.length)
      const span = close === -1 ? marks.length : close + marks.length - at
      out += line.slice(at, at + span)
      at += span
      continue
    }
    const found = opening(next, at)
    if (!found) {
      out += line.slice(at)
      break
    }
    const mark = line.slice(at, found.from).search(/[\\`]/)
    if (mark !== -1) {
      out += line.slice(at, at + mark)
      at += mark
      continue
    }
    const kept = row && found.close === '-->' ? widthsNoteEnd(line, found.to, next) : -1
    if (kept !== -1) {
      out += line.slice(at, kept)
      at = kept
      continue
    }
    if (found.from > holders && next(found.close, found.to) === -1 && !closedBelow(found.close)) {
      out += line.slice(at, found.to)
      at = found.to
      continue
    }
    out += line.slice(at, found.from)
    opened = found.from
    at = found.to
    open = found.close
  }
  return { text: out, inside: open }
}
const QUOTE_LEAD = /^(?:[ \t]*>)+/
function keptInQuote(line: string, text: string, quoted: string): string {
  if (!quoted || text.startsWith(quoted)) return text
  const lead = QUOTE_LEAD.exec(line)?.[0] ?? ''
  return lead.replace(/[ \t]/g, '') === quoted.replace(/[ \t]/g, '') ? lead + text : text
}
export function withoutComments(source: string, keepsWidths = false): string {
  if (!COMMENTS.some((one) => source.includes(one.open))) return source
  return strippedLines(source, keepsWidths).join('\n')
}
export class NoteLines {
  private code = new CodeBlocks()
  private within: CodeBlocks | null = null
  private quoted = ''
  private at: number
  inside: string | null = null
  block = false
  hidden = false
  shown = ''
  constructor(
    private readonly below: Below,
    at = 0,
    private readonly keepsWidths = false,
  ) {
    this.at = at
  }
  goingOn(below: Below, at: number): NoteLines {
    const twin = new NoteLines(below, at, this.keepsWidths)
    twin.code = this.code.copy()
    twin.within = this.within?.copy() ?? null
    twin.quoted = this.quoted
    twin.inside = this.inside
    twin.block = this.block
    return twin
  }
  get standing(): string {
    return `${this.inside ?? ''} ${this.inside ? this.quoted : ''} ${this.code.standing}`
  }
  get reader(): CodeBlocks {
    return this.within ?? this.code
  }
  get formula(): number {
    return this.code.formula
  }
  get raw(): boolean {
    return this.code.raw
  }
  line(line: string): CodeLine {
    this.at += line.length + 1
    this.shown = line
    this.hidden = this.within !== null
    if (this.within) {
      const kind = this.within.line(line, this.below, this.at)
      const { text, inside } = this.stripped(line)
      this.shown = keptInQuote(line, text, this.quoted)
      const drawn = this.code.line(this.shown, this.below, this.at)
      this.inside = inside
      if (inside === null) this.within = null
      this.block &&= inside !== null
      return drawn === HELD ? HELD : kind === HELD ? CODE : kind
    }
    if (!COMMENTS.some((one) => line.includes(one.open))) return this.code.line(line, this.below, this.at)
    const before = this.code.copy()
    const kind = this.code.line(line, this.below, this.at)
    if (kind === CODE) return kind
    if (kind === OPENS) {
      const mark = this.code.fence ?? ''
      const opens = line.indexOf(mark) + mark.length
      this.shown = line.slice(0, opens) + stripLine(line.slice(opens), null).text
      return kind
    }
    const { text, inside } = this.stripped(line)
    if (text === line) return kind
    this.shown = text
    this.hidden = text.trim() === ''
    this.inside = inside
    if (inside !== null) {
      this.within = this.code
      this.block = kind === WORDS && /^\s*<!--/u.test(line)
      this.quoted = QUOTE_LEAD.exec(line)?.[0] ?? ''
    }
    this.code = before
    const drawn = this.code.line(text, this.below, this.at)
    return inside === null ? drawn : kind
  }
  private stripped(line: string) {
    return stripLine(line, this.inside, this.keepsWidths, undefined, (close) => this.below.last(close) >= this.at)
  }
}
export function closingFence(text: string): string | null {
  const reader = new NoteLines(belowIn(text, true))
  for (const line of text.split('\n')) reader.line(line)
  return reader.reader.closingLine
}
function strippedLines(source: string, keepsWidths = false): string[] {
  const reader = new NoteLines(belowIn(source), 0, keepsWidths)
  return source.split('\n').map((line) => {
    reader.line(line)
    return reader.shown
  })
}
export function noteWithoutComments(source: string): string {
  const block = frontMatterBlock(source)
  if (!block) return withoutComments(source)
  return (
    source.slice(0, block.body.from) +
    valuesWithoutComments(source.slice(block.body.from, block.body.to)) +
    source.slice(block.body.to, block.to) +
    withoutComments(source.slice(block.to))
  )
}
function valuesWithoutComments(body: string): string {
  if (!COMMENTS.some((one) => body.includes(one.open))) return body
  const lines = body.split('\n')
  const out: string[] = []
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] ?? ''
    const { text, inside } = stripLine(line, null)
    if (inside === null) {
      out.push(text)
      continue
    }
    const closes = text.trim() === '' ? lines.findIndex((one, below) => below > at && one.includes(inside)) : -1
    if (closes === -1) {
      out.push(line)
      continue
    }
    out.push(text, ...lines.slice(at + 1, closes).map(() => ''), stripLine(lines[closes] ?? '', inside).text)
    at = closes
  }
  return out.join('\n')
}
