import { isHeading } from './lead'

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
export const WORDS = 0
export const CODE = 1
export const OPENS = 2
export const HELD = 3
export type CodeLine = typeof WORDS | typeof CODE | typeof OPENS | typeof HELD
type Container = { quote: true } | { quote: false; width: number }
type Leaf = null | 'paragraph' | 'indented' | { mark: string } | { tag: string }
interface Maths {
  depth: number
  outside: boolean
  lines: number
}
const MARKER = /^([-*+]|(\d{1,9})[.)])( *)([^\n]?)/
export const BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const NEST_DEEPEST = 100
function expanded(line: string): string {
  if (!line.includes('\t')) return line
  let out = ''
  for (const one of line) out += one === '\t' ? ' '.repeat(4 - (out.length % 4)) : one
  return out
}
function spacesAt(line: string, at: number): number {
  let over = 0
  while (line.charAt(at + over) === ' ') over++
  return over
}
const MATHS_MARK = /^ {0,3}\$\$(?:[ \t]+\^[A-Za-z0-9-]+)?[ \t]*$/
const RAW_OPEN = /^ {0,3}<(pre|script|style|textarea)(?:[\s>]|$)/i
const closesRaw = (rest: string, tag: string): boolean => new RegExp(`</${tag}>`, 'i').test(rest)
export class CodeBlocks {
  private containers: Container[] = []
  private leaf: Leaf = null
  private maths: Maths[] = []
  private rest = ''
  private kept = 0
  private outside = false
  formula = 0
  private named: string | null = null
  private shut = false
  copy(): CodeBlocks {
    const copy = new CodeBlocks()
    copy.containers = [...this.containers]
    copy.leaf = this.leaf
    copy.maths = this.maths.map((one) => ({ ...one }))
    return copy
  }
  get standing(): string {
    return JSON.stringify([
      this.containers,
      this.leaf,
      this.maths.map((one) => [one.depth, one.outside, one.lines > 0]),
    ])
  }
  get raw(): Leaf {
    return this.leaf !== null && typeof this.leaf === 'object' && 'tag' in this.leaf ? this.leaf : null
  }
  get inFormula(): boolean {
    return this.maths.length > 0
  }
  get closedName(): string | null {
    return this.named
  }
  get closedFence(): boolean {
    return this.shut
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
    return this.leaf !== null && typeof this.leaf === 'object' && 'mark' in this.leaf ? this.leaf.mark : null
  }
  line(raw: string): CodeLine {
    const line = expanded(raw.endsWith('\r') ? raw.slice(0, -1) : raw)
    this.formula = 0
    const kind = this.read(line)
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
  private read(line: string): CodeLine {
    this.named = null
    this.shut = false
    const { at, matched } = this.entered(line, this.containers.length)
    const rest = line.slice(at)
    this.rest = rest
    this.kept = matched
    this.outside = false
    if (matched < this.containers.length) {
      if (this.leaf === 'paragraph' && rest.trim() !== '' && !this.opensBlock(rest)) {
        this.outside = this.containers.slice(matched).some((one) => one.quote)
        if (!this.outside) this.kept = this.containers.length
        return WORDS
      }
      this.containers.length = matched
      this.leaf = null
    }
    if (this.leaf !== null && typeof this.leaf === 'object') {
      if ('tag' in this.leaf) {
        if (closesRaw(rest, this.leaf.tag)) this.leaf = null
        return HELD
      }
      if (closesFence(rest, this.leaf.mark)) {
        this.leaf = null
        this.named = fenceName(rest)
        this.shut = true
      }
      return CODE
    }
    if (this.leaf === 'indented') {
      if (rest.trim() === '' || spacesAt(rest, 0) >= 4) return CODE
      this.leaf = null
    }
    return this.open(rest)
  }
  private opensBlock(rest: string): boolean {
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
      this.marker(text, false) !== null
    )
  }
  private marker(text: string, interrupting: boolean): number | null {
    const found = MARKER.exec(text)
    if (!found) return null
    const [, mark = '', number, spaces = '', next = ''] = found
    if (spaces === '' && next !== '') return null
    if (interrupting && (next === '' || (number !== undefined && Number(number) !== 1))) return null
    if (next === '' || spaces.length > 4) return mark.length + 1
    return mark.length + spaces.length
  }
  private open(start: string): CodeLine {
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
      const width = this.marker(text, this.leaf === 'paragraph')
      if (width === null) break
      this.containers.push({ quote: false, width: indent + width })
      this.leaf = null
      rest = text.length > width ? text.slice(width) : ''
    }
    this.rest = rest
    if (rest.trim() === '') {
      this.leaf = null
      return WORDS
    }
    if (spacesAt(rest, 0) >= 4) {
      if (this.leaf === 'paragraph') return WORDS
      this.leaf = 'indented'
      return CODE
    }
    const tag = RAW_OPEN.exec(rest)?.[1]
    if (tag) {
      this.leaf = closesRaw(rest, tag) ? null : { tag }
      return HELD
    }
    const mark = fenceMark(rest)
    if (mark !== null) {
      this.leaf = { mark }
      return OPENS
    }
    this.leaf = isHeading(rest) || BREAK.test(rest) ? null : 'paragraph'
    return WORDS
  }
}
export function formulaEnd(text: string): number {
  const code = new CodeBlocks()
  for (let from = 0, lines = 0; from <= text.length; lines++) {
    const next = text.indexOf('\n', from)
    const end = next === -1 ? text.length : next
    code.line(text.slice(from, end))
    if (lines > 0 && code.formula === lines) return end
    if (!code.inFormula) return -1
    from = end + 1
  }
  return -1
}
