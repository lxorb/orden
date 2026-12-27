import { Autolink, type Element, Emoji, parser } from '@lezer/markdown'
import { blockParser } from './grammar'
import { literalEntities } from './html'
import { columnOf } from './lead'
import { codeAndWords } from './tags'
import { Hashtag, wordParser } from './word-grammar'
import { OPENS_MARKUP } from './words'

const BLANK = /\s/
const A_CODE_SPAN = /(`{1,3})([^`]+)\1(?!`)/y
const A_STRONG = /(\*\*|__)([^`*_[\]\\<%$=]+)\1/y
const ADDRESS = /https?:\/\/|www\./
const HELD_IN_ADDRESS = /[[\]`\\]/g
const heldAddress = (address: string): string => address.replace(HELD_IN_ADDRESS, '\\$&')
const addressParser = parser.configure([
  Autolink,
  Hashtag,
  { remove: ['Entity', 'InlineCode', 'HTMLTag', 'Emphasis', 'HardBreak', 'Link', 'Image', 'LinkEnd'] },
])
function addressesIn(text: string): Map<number, string> {
  const found = new Map<number, string>()
  if (!ADDRESS.test(text)) return found
  const written = heldAddress(text)
  let read = 0
  let at = 0
  for (const { from, to } of addressParser.parseInline(written, 0)) {
    const address = written.slice(from, to)
    if (address.search(ADDRESS) !== 0) continue
    at += written.slice(read, from).replace(/\\([[\]`\\])/g, '$1').length
    const shown = address.replace(/\\([[\]`\\])/g, '$1')
    if (!shown.includes('%%')) found.set(at, shown)
    at += shown.length
    read = to
  }
  return found
}
function unmistakable(text: string, at: number, found: RegExpExecArray): boolean {
  const run = found[0]
  const marker = run[0]
  const inside = found[2] ?? ''
  if (text[at - 1] === marker || text[at + run.length] === marker) return false
  return !BLANK.test(inside[0] ?? ' ') && !BLANK.test(inside.at(-1) ?? ' ')
}
const A_RUN = /[`*_]/
function keptAt(text: string, at: number): string | null {
  if (!A_RUN.test(text[at] ?? '')) return null
  for (const pattern of [A_CODE_SPAN, A_STRONG]) {
    pattern.lastIndex = at
    const found = pattern.exec(text)
    if (found && unmistakable(text, at, found)) return found[0]
  }
  return null
}
const thingParser = parser.configure([
  Emoji,
  { remove: ['Escape', 'InlineCode', 'Emphasis', 'HardBreak', 'Link', 'Image', 'LinkEnd'] },
])
const NO_EMOJI = /^:\d\d?:$/
function thingsIn(text: string): Set<number> {
  const found = new Set<number>()
  for (const { from, to } of thingParser.parseInline(text, 0)) {
    const thing = text.slice(from, to)
    if (!NO_EMOJI.test(thing)) found.add(thing.startsWith(':') ? to - 1 : from)
  }
  return found
}
const readsAt = (pieces: readonly (Element & { children?: readonly Element[] })[], at: number): boolean =>
  pieces.some(({ from, to, children }) => from <= at && at < to && (!children?.length || readsAt(children, at)))
const A_MARK = /[\\*_~^$%=[\]`]/
const ALWAYS = /[[\]`]/
const EDGES = [' ', 'x', '.']
function readsBetween(before: string | undefined, one: string, after: string | undefined): boolean {
  if (before === one || ALWAYS.test(one)) return true
  return (before ? [before === '\\' ? '\\\\' : before] : EDGES).some((left) =>
    (after ? [after === one ? '\\' : after] : EDGES).some((right) =>
      readsAt(wordParser.parseInline(`${one}x${left}${one}${right}x${one}`, 0), 2 + left.length),
    ),
  )
}
function isWords(text: string): boolean {
  const first = blockParser.parse(text).topNode.firstChild
  return !first || (first.name === 'Paragraph' && !first.nextSibling)
}
export function escapeText(text: string, { addresses = false }: { addresses?: boolean } = {}): string {
  const found = addressesIn(text)
  const untagged = text.replace(OPENS_MARKUP, ' ')
  const things = thingsIn(untagged)
  const asked = new Map<string, boolean>()
  const isMark = (at: number): boolean => {
    if (!A_MARK.test(text.charAt(at))) return false
    const around = text.slice(Math.max(at - 1, 0), at + 2)
    const known = asked.get(around) ?? readsBetween(text[at - 1], text.charAt(at), text[at + 1])
    if (at > 0) asked.set(around, known)
    return known
  }
  let out = ''
  let addressEnd = 0
  let strongEnd = -1
  for (let at = 0; at < text.length;) {
    const address = found.get(at)
    if (address) addressEnd = at + address.length
    if (addresses && address) {
      out += heldAddress(literalEntities(address))
      at = addressEnd
      continue
    }
    const run = at >= addressEnd ? keptAt(text, at) : null
    const strong = run !== null && !run.startsWith('`')
    if (strong) strongEnd = at + run.length - 2
    const kept = strong || at === strongEnd ? text.slice(at, at + 2) : (run ?? text.charAt(at))
    const held = kept.length === 1 && (kept !== untagged.charAt(at) || things.has(at) || isMark(at))
    out += held ? `\\${kept}` : kept
    at += kept.length
  }
  const line = out.trim()
  const plain = [line, `${line} x`, `${line.replace(/[^|]/g, 'x')}\n${line}`].every(isWords)
  return plain ? out : out.replace(/^\s*\d*/, '$&\\')
}
const A_LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/
export function plainWords(text: string): string {
  let listOpen = false
  let blankBefore = true
  return text
    .split('\n')
    .map((line) => {
      const indent = /^[ \t]*/.exec(line)?.[0] ?? ''
      const deep = columnOf(indent) >= 4
      const blank = !line.trim()
      const marker = A_LIST_ITEM.exec(line)?.[0]
      const wasBlank = blankBefore
      blankBefore = blank
      if (marker && (!deep || listOpen)) {
        listOpen = true
        return marker + escapeText(line.slice(marker.length), { addresses: true })
      }
      if (!blank) listOpen &&= !wasBlank || indent.length > 0
      const words = escapeText(line.slice(indent.length), { addresses: true })
      return (deep && !listOpen ? NO_BREAK.repeat(columnOf(indent)) : indent) + words
    })
    .join('\n')
}
const NO_BREAK = '\u00a0'
const AN_ESCAPE = /\\([!-/:-@[-`{-~])/g
export const shownWords = (text: string): string =>
  codeAndWords(text)
    .map((one) => (one.code ? one.text : one.text.replace(AN_ESCAPE, '$1')))
    .join('')
const HELD = 0xe000
export const heldEscapes = (text: string): string =>
  codeAndWords(text)
    .map((one) =>
      one.code
        ? one.text
        : one.text.replace(AN_ESCAPE, (_, char: string) => String.fromCharCode(HELD + char.charCodeAt(0))),
    )
    .join('')
export const released = (text: string, asWritten = false): string =>
  text.replace(/[-]/g, (one) => {
    const char = String.fromCharCode(one.charCodeAt(0) - HELD)
    return asWritten ? `\\${char}` : char
  })
const CODE_HELD = 0xf000
const A_HELD_CODE = /[-]/g
const A_FOOTNOTE = /\s*\[\^[^\]\s]+\]/g
const A_WIKILINK = /!?\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g
const A_LINK =
  /!?\[((?:[^[\]]|\[[^[\]]*\])*)\](?:\((?:[^()\s]|\([^()\s]*\))*(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)|\[[^\]]*\])/g
const AN_AUTOLINK = /<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/g
const A_TAG = /<!--[\s\S]*?-->|<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>/g
const MARKS = [
  /\*\*(?=\S)(.*?\S)\*\*/g,
  /(?<![\p{L}\p{N}_])__(?=\S)(.*?\S)__(?![\p{L}\p{N}_])/gu,
  /~~(?=\S)(.*?\S)~~/g,
  /==(?=\S)(.*?\S)==/g,
  /(?<!\*)\*(?=[^\s*])(.*?[^\s*])\*(?!\*)/g,
  /(?<![\p{L}\p{N}_])_(?=[^\s_])(.*?[^\s_])_(?![\p{L}\p{N}_])/gu,
]
function unmarked(text: string): string {
  let out = text
  for (let was = ''; was !== out;) {
    was = out
    for (const mark of MARKS) out = out.replace(mark, '$1')
  }
  return out
}
function codeWords(span: string): string {
  const run = /^`+/.exec(span)?.[0].length ?? 1
  const inside = span.slice(run, -run)
  return inside.startsWith(' ') && inside.endsWith(' ') && inside.trim() ? inside.slice(1, -1) : inside
}
export function headingWords(text: string): string {
  const codes: string[] = []
  const held = codeAndWords(text)
    .map((one) => {
      if (one.code) return String.fromCharCode(CODE_HELD + codes.push(codeWords(one.text)) - 1)
      return heldEscapes(one.text)
    })
    .join('')
  const words = unmarked(
    held
      .replace(A_FOOTNOTE, '')
      .replace(A_WIKILINK, (_, target: string, alias?: string) => (alias?.trim() ? alias : target))
      .replace(A_LINK, '$1')
      .replace(AN_AUTOLINK, '$1')
      .replace(A_TAG, ''),
  )
  return released(words).replace(A_HELD_CODE, (one) => codes[one.charCodeAt(0) - CODE_HELD] ?? '')
}
