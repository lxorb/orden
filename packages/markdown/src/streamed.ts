import { closingFence } from './comments'
import { belowIn, CODE, CodeBlocks, OPENS } from './fences'
import { holdersEnd } from './lead'
import { rowsOf } from './links'

type Maths = 'inline' | 'display' | null
const BLANK = /[ \t]/
const LINE_LEAD = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*/
const MAY_BE_MORE = /^(?:\d{1,9}|`+|~+|[-*_ \t]+)?$|^(?:```|~~~)/
const NOTHING_BELOW = belowIn('', true)
export class TexDelimiters {
  #rest = ''
  #blocks = new CodeBlocks()
  #line = ''
  #code = 0
  #maths: Maths = null
  #row = false
  #breakNext = false
  push(piece: string): string {
    this.#rest += piece
    return this.#run(false)
  }
  end(): string {
    return this.#run(true)
  }
  #run(final: boolean): string {
    const text = this.#rest
    let out = ''
    let at = 0
    const write = (words: string) => {
      if (!words) return
      const said = this.#breakNext && !words.startsWith('\n') ? `\n${words}` : words
      this.#breakNext = false
      out += said
      const lines = said.split('\n')
      const last = lines.pop() ?? ''
      for (const line of lines) {
        this.#blocks.line(this.#line + line, NOTHING_BELOW, 0)
        this.#line = ''
      }
      this.#line += last
    }
    const spoken = () => /[^ \t>]/.test(this.#line)
    const blanks = (from: number) => {
      let to = from
      while (to < text.length && BLANK.test(text.charAt(to))) to++
      return to
    }
    const run = (from: number) => {
      let to = from
      while (to < text.length && text[to] === text[from]) to++
      return to
    }
    reading: while (at < text.length) {
      const one = text.charAt(at)
      if (one === '\n') {
        if (!spoken() || this.#code === Infinity) this.#code = 0
        if (!spoken() && this.#maths === 'inline') this.#maths = null
        write('\n')
        at++
        continue
      }
      if (!this.#line && this.#maths !== 'display') {
        const end = text.indexOf('\n', at)
        const line = text.slice(at, end === -1 ? undefined : end)
        const rest = line.slice(holdersEnd(line))
        if (end === -1 && !final && MAY_BE_MORE.test(rest)) break reading
        this.#row = this.#maths === null && rest.startsWith('|')
        const kind = this.#blocks.copy().line(line, NOTHING_BELOW, 0)
        if (kind === CODE || kind === OPENS) {
          this.#code = Infinity
          this.#maths = null
        }
      }
      if (one === '`' && this.#maths === null) {
        const to = run(at)
        if (to === text.length && !final) break reading
        const size = to - at
        if (this.#code === 0) this.#code = size
        else if (this.#code === size) this.#code = 0
        write(text.slice(at, to))
        at = to
        continue
      }
      if (this.#code > 0) {
        write(one)
        at++
        continue
      }
      if (one === '\\') {
        if (at + 1 === text.length) {
          if (!final) break reading
          write(one)
          at++
          continue
        }
        const next = text.charAt(at + 1)
        if (next === '(' && this.#maths === null) {
          const from = blanks(at + 2)
          if (from === text.length && !final) break reading
          write('$')
          this.#maths = 'inline'
          at = from
          continue
        }
        if (next === '[' && this.#maths === null) {
          const from = blanks(at + 2)
          if (from === text.length && !final) break reading
          write(spoken() ? '\n$$' : '$$')
          if (text.charAt(from) !== '\n') write('\n')
          this.#maths = 'display'
          at = from
          continue
        }
        if (next === ')' && this.#maths === 'inline') {
          write('$')
          this.#maths = null
          at += 2
          continue
        }
        if (next === ']' && this.#maths === 'display') {
          write(this.#line ? '\n$$' : '$$')
          this.#maths = null
          this.#breakNext = true
          at += 2
          continue
        }
        write(text.slice(at, at + 2))
        at += 2
        continue
      }
      if (BLANK.test(one) && this.#maths !== null) {
        const to = blanks(at)
        const closer = this.#maths === 'inline' ? '\\)' : '\\]'
        const ahead = text.slice(to)
        if (!final && ahead.length < closer.length && closer.startsWith(ahead)) break reading
        if (!text.startsWith(closer, to)) write(text.slice(at, to))
        at = to
        continue
      }
      write(one === '|' && this.#row && this.#maths === 'inline' ? '\\|' : one)
      at++
    }
    this.#rest = text.slice(at)
    return out
  }
}
export function dollarMaths(text: string): string {
  if (!text.includes('\\(') && !text.includes('\\[')) return text
  const spelled = new TexDelimiters()
  return spelled.push(text) + spelled.end()
}
const TEX_LIKE = /[\\^_{}]/
export function settled(text: string): string {
  const written = text.replace(/\n$/, '')
  const closer = closingFence(written)
  if (closer) return `${written}\n${closer}`
  let display: { at: number; inline: string } | null = null
  const rows = rowsOf(text)
  for (const { text: line, from: start, code } of rows) {
    if (code) continue
    const rest = line.slice(LINE_LEAD.exec(line)?.[0].length ?? 0)
    if (display) {
      if (rest.trimEnd().endsWith('$$')) display = null
      continue
    }
    const trimmed = rest.trimEnd()
    if (trimmed.startsWith('$$') && !(trimmed.length > 4 && trimmed.endsWith('$$'))) {
      display = { at: start, inline: trimmed.slice(2).trim() }
    }
  }
  if (display) {
    const formula = text.slice(display.at).replace(/^[^$]*\$\$/, '')
    if (!formula.trim()) return text.slice(0, display.at).trimEnd()
    if (!formula.includes('\n')) return `${text.trimEnd()}$$`
    return `${text.trimEnd()}\n$$`
  }
  const last = rows.at(-1)
  const closers = last && !last.code ? closersFor(last.text.trimEnd()) : ''
  return closers ? text.trimEnd() + closers : text
}
function closersFor(line: string): string {
  const open: { mark: string; at: number }[] = []
  let at = 0
  while (at < line.length) {
    const one = line.charAt(at)
    if (one === '\\') {
      at += 2
      continue
    }
    if (one === '`') {
      let to = at
      while (line[to] === '`') to++
      const mark = line.slice(at, to)
      const close = line.indexOf(mark, to)
      if (close === -1) {
        open.push({ mark, at })
        break
      }
      at = close + mark.length
      continue
    }
    if (one === '$') {
      if (line[at + 1] === '$') {
        at += 2
        continue
      }
      const top = open.at(-1)
      if (top?.mark === '$') open.pop()
      else open.push({ mark: '$', at })
      at++
      continue
    }
    if (one === '*' && line[at + 1] === '*') {
      const top = open.at(-1)
      if (top?.mark === '**') open.pop()
      else if (!open.some((one) => one.mark === '$')) open.push({ mark: '**', at })
      at += 2
      continue
    }
    at++
  }
  let close = ''
  for (const one of open.reverse()) {
    const formula = line.slice(one.at + 1)
    if (one.mark === '$' && (!/^\S/.test(formula) || !TEX_LIKE.test(formula))) continue
    close += one.mark
  }
  return close
}
