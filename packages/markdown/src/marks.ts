import { Table, TaskList } from '@lezer/markdown'
import { blockConstructs } from './grammar'
import { HIGHLIGHT_COLOURS, writeHighlight } from './highlights'
import { wordParser } from './word-grammar'

export const pageParser = wordParser.configure([Table, TaskList, ...blockConstructs])
const MARKS: Readonly<Record<string, { mark: string; name: string }>> = {
  em: { mark: '*', name: 'Emphasis' },
  strong: { mark: '**', name: 'StrongEmphasis' },
  del: { mark: '~~', name: 'Strikethrough' },
  sup: { mark: '^', name: 'Superscript' },
  sub: { mark: '~', name: 'Subscript' },
  mark: { mark: '==', name: 'Highlight' },
  code: { mark: '`', name: 'InlineCode' },
}
const CUT = '\0'
export const SEAM = `<${CUT}`
const MOST_READINGS = 12
const LOOSE = /\\[^]|[*_~^$%=:<]/g
const HOLDS_SIGNS =
  /Mark$|Delimiter$|^(?:HTMLTag|URL|Target|Inline|Emoji|Wikilink|Percent|\w*Emphasis|Strike|High|Su\w+script)/
const RAISED = new Set(['sup', 'sub'])
const TAGS = new Set(['sup', 'sub', 'mark', 'code'])
const PLAIN = new Set(['Document', 'Paragraph'])
const A_TAG = /^<(\/?)(\w+)(?: class="([\w-]+)")?>$/
const ANY_TAG = /(?<!\\)(?:\\\\)*<\/?\w+>/g
const A_HELD = /\\([^|])/g
const ALL_SIGNS = /[!-/:-@[-`{}~]/g
const SWALLOWS = /(?<!\\)(?:\\\\)*[[\]]/
const AN_ADDRESS = /(?<!\]\(https?):\/\/|(?<=www)\./g
const SIGN = /[!-/:-@[-`{-~]/
const LETTERS = /[\p{L}\p{N}](?:[^]*[\p{L}\p{N}])?/u
interface Marked {
  tag: string
  raw: string
  open: string
  close: string
  name: string
  from: number
  to: number
  within: Marked | undefined
}
interface Reading {
  name: string
  from: number
  to: number
}
const keyOf = ({ name, from, to }: Reading): string => `${name} ${from} ${to}`
function readings(text: string, placeOf: readonly number[]): Reading[] {
  const found: Reading[] = []
  pageParser.parse(text).iterate({
    enter({ name, from, to }) {
      if (name === 'Escape' && SIGN.test(text.charAt(from + 1))) return
      const aimed = name === 'URL' && text.startsWith('](', from - 2)
      const one = { name: aimed ? 'Target' : name, from: placeOf[from] ?? 0, to: placeOf[to] ?? 0 }
      if (one.from < one.to && !PLAIN.has(name)) found.push(one)
    },
  })
  return found
}
function asTag(one: Marked): boolean {
  if (!TAGS.has(one.tag) || one.open === one.raw) return false
  Object.assign(one, { open: one.raw, close: `</${one.tag}>` })
  return true
}
export const codeTagged = (said: string): string => `<code>${said.replace(ALL_SIGNS, '\\$&')}</code>`
function fenced(one: Marked, words: string) {
  const said = words.slice(one.from, one.to).replace(A_HELD, '$1')
  const runs = new Set(said.match(/`+/g))
  while (runs.has(one.open)) one.open += '`'
  const pad = /^`|`$|^ .*[^ ].* $/.test(said) ? ' ' : ''
  Object.assign(one, { open: one.open + pad, close: pad + one.open })
}
function read(text: string): { words: string; marks: Marked[]; known: Map<string, Reading> } {
  const marks: Marked[] = []
  const open: Marked[] = []
  const closed = new Map<string, Marked>()
  const placeOf: number[] = []
  let words = ''
  const pass = (to: number) => {
    while (placeOf.length < to) {
      const at = placeOf.push(words.length) - 1
      if (text.startsWith(SEAM, at)) placeOf.push(words.length)
      else words += text.charAt(at)
    }
  }
  pageParser.parse(text).iterate({
    enter({ name, from, to }) {
      const raw = name === 'HTMLTag' ? text.slice(from, to) : ''
      const [, closes, tag = '', className] = A_TAG.exec(raw) ?? []
      const { mark, name: kind = '' } = MARKS[tag] ?? {}
      const closing = closes && mark ? open.pop() : undefined
      if (name !== 'Document' && name !== 'Escape') for (const one of open) if (RAISED.has(one.tag)) asTag(one)
      if (!mark) return
      pass(from)
      while (placeOf.length < to) placeOf.push(words.length)
      const place = words.length
      if (closing) closed.set(closing.raw, Object.assign(closing, { to: place }))
      if (closes) return
      const [within, last] = [open.at(-1), closed.get(raw)]
      if (last?.to === place && last.within === within) return void open.push(last)
      const tone = HIGHLIGHT_COLOURS.find((one) => one.className && one.className === className)
      const opening = mark + (tone ? writeHighlight('', tone) : '')
      const one = { tag, raw, name: kind, open: opening, close: mark, from: place, to: place, within }
      if (!open.some((outer) => outer.tag === tag)) marks.push(one)
      open.push(one)
    },
  })
  pass(text.length + 1)
  for (const one of marks) if (one.tag === 'code') fenced(one, words)
  return { words, marks, known: new Map(readings(text, placeOf).map((one) => [keyOf(one), one])) }
}
function write(words: string, marks: readonly Marked[], held: ReadonlySet<number>) {
  const ends = marks.flatMap(({ open, close, from, to }, order) => [
    { written: open, at: from, opens: 1, far: -to, order },
    { written: close, at: to, opens: 0, far: -from, order: -order },
  ])
  for (const at of held) ends.push({ written: '\\', at, opens: 2, far: 0, order: 0 })
  ends.sort((a, b) => a.at - b.at || a.opens - b.opens || a.far - b.far || a.order - b.order)
  const bare = new Set<number>()
  for (const { tag, raw, open, from, to } of marks)
    if (tag === 'code' && open !== raw)
      for (const { index } of words.slice(from, to).matchAll(A_HELD)) bare.add(from + index)
  const placeOf: number[] = []
  let text = ''
  let read = 0
  for (const { written, at } of [...ends, { written: ' ', at: words.length }]) {
    for (; read < at; read++) {
      if (bare.has(read)) continue
      placeOf.push(bare.has(read - 1) ? read - 1 : read)
      text += words.charAt(read)
    }
    text += written
    while (placeOf.length < text.length) placeOf.push(at)
  }
  text = text.slice(0, -1)
  return { text, found: readings(text, placeOf) }
}
function lessened(one: Marked, shapes: string): boolean {
  if (asTag(one)) return true
  const said = shapes.slice(one.from, one.to)
  const letters = LETTERS.exec(said)
  if (!letters || letters[0].length === said.length || said.replace(LETTERS, '').includes(CUT)) return false
  one.from += letters.index
  one.to = one.from + letters[0].length
  return true
}
function forgedAt(forged: readonly Reading[], words: string): number[] {
  const signs: number[] = []
  let settled = 0
  for (const { name, from, to } of forged) {
    const said = words.slice(from, to)
    if (name !== 'URL') {
      const at = said.search(SIGN)
      if (at >= 0) signs.push(from + at)
    } else if (from >= settled && SWALLOWS.test(said)) {
      const run = said + (/^\S*/.exec(words.slice(to))?.[0] ?? '')
      settled = from + run.length
      for (const { index } of run.matchAll(AN_ADDRESS)) signs.push(from + index)
    }
  }
  return signs
}
export function marked(tagged: string): string {
  const { words, marks, known } = read(tagged)
  const lines = words.split(/(?<! {2})\n/).flatMap((line, at) => new Array<number>(line.length + 1).fill(at))
  const chars = words.replace(ANY_TAG, (tag) => CUT.repeat(tag.length)).split('')
  for (const { tag, from, to } of marks) if (tag === 'code') chars.fill('x', from, to)
  const shapes = chars.join('')
  const fixed = new Array<boolean>(words.length)
  for (const { name, from, to } of known.values()) if (HOLDS_SIGNS.test(name)) fixed.fill(true, from, to)
  const held = new Set<number>()
  const reread = new Map<number | undefined, number>()
  for (let kept = marks; ;) {
    const { text, found } = write(words, kept, held)
    const are = new Set(found.map(keyOf))
    const missed = kept.filter((one) => one.open !== one.raw && !are.has(keyOf(one)))
    let unsettled = missed.map((one) => one.from)
    if (!missed.length) {
      for (const one of kept) known.set(keyOf(one), one)
      const forged = found.filter((one) => one.name !== 'Target' && !known.has(keyOf(one)))
      unsettled = forgedAt(forged, words).filter((at) => !held.has(at))
      if (!unsettled.length) return text
      for (const at of unsettled) held.add(at)
    }
    for (const line of new Set(unsettled.map((at) => lines[at]))) reread.set(line, (reread.get(line) ?? 0) + 1)
    const last = (at: number) => reread.get(lines[at]) === MOST_READINGS
    const gone = new Set<Marked>()
    let end = -1
    for (const one of missed.sort((a, b) => a.to - b.to || b.from - a.from)) {
      if (one.from <= end) continue
      end = one.to
      if (!lessened(one, shapes)) gone.add(one)
    }
    for (const one of kept) if (last(one.from) && one.open !== one.raw && !asTag(one)) gone.add(one)
    kept = kept.filter((one) => !gone.has(one))
    if ([...reread.values()].includes(MOST_READINGS))
      for (const { 0: sign, index } of words.matchAll(LOOSE))
        if (sign.length === 1 && last(index) && !fixed[index]) held.add(index)
  }
}
