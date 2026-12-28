import { EditorSelection, type EditorState, type SelectionRange, type TransactionSpec } from '@codemirror/state'
import { fenceMark } from '@orden/markdown/fences'
import { calloutEnd, headingMark, holdersEnd, isItem, leadOf, quoteEnd, underOf } from '@orden/markdown/lead'
import { enclosingNamed, nodeAt } from './nodes'
import { emptyItemAt, everywhere, keptBreak, type Landing, withLineFeeds } from './paste'
import { putIn } from './shared'

type Marks = (line: string) => boolean
function sameKind(prefix: string, start = 0): { outer: string; marks: Marks } | null {
  const { quote, indent, marker, words } = leadOf(prefix.slice(start))
  if (marker) {
    const marks: Marks = (line) => leadOf(line, 0).marker.slice(-1) === marker.slice(-1)
    return sameKind(prefix, start + words) ?? { outer: prefix.slice(0, start + indent), marks }
  }
  const mark = prefix.slice(0, start + quote).lastIndexOf('>')
  return quote ? { outer: prefix.slice(0, mark), marks: (line) => line.startsWith('>') } : null
}
function siblingIndent(lines: readonly string[], marks: Marks, most: number): string | null {
  let fenced = false
  let found: string | null = null
  for (const one of lines) {
    if (fenceMark(one.trimStart())) fenced = !fenced
    if (fenced || !marks(one.trimStart())) continue
    const indent = /^[ \t]*/.exec(one)?.[0] ?? ''
    if (indent.length <= most && (found === null || indent.length < found.length)) found = indent
  }
  return found
}
const closesBlock = (text: string): boolean => headingMark(text) !== '' || /^(?:\||`{3,}|~{3,}|\$\$)/.test(text)
const takesLazy = (text: string): boolean => text.trimStart().startsWith('>') || isItem(text.trimStart())
const opensBlock = (text: string): boolean =>
  text.startsWith('>') || isItem(text) || closesBlock(text) || /^(?:-{3,}|\*{3,}|_{3,})$/.test(text)
function intoEmptyItem(state: EditorState, range: SelectionRange, text: string): Landing | null {
  const line = state.doc.lineAt(range.from)
  const lead = isItem(text) ? emptyItemAt(state, range) : null
  if (!lead) return null
  const kept = line.text.slice(0, lead.indent)
  const body = text.replace(/\n/g, `\n${kept}`)
  const from = line.from + kept.length
  const under = lazyLineBelow(state, line.number + 1) ? `\n${kept.trimEnd()}` : ''
  return putIn({ from, to: line.to }, body, under)
}
function inTable(state: EditorState, at: number): boolean {
  return enclosingNamed(nodeAt(state, at, 1), 'Table') !== null
}
function lazyLineBelow(state: EditorState, number: number): boolean {
  if (number > state.doc.lines) return false
  const text = state.doc.line(number).text.trimStart()
  return text !== '' && !opensBlock(text)
}
export function placed(state: EditorState, written: string): TransactionSpec {
  const text = withLineFeeds(written)
  return everywhere(state, (range) => placedAt(state, keptBreak(state, range, text), text))
}
const quoteDepth = (text: string): number => leadOf(text).quotes
const unquoted = (line: string, marks: number): string => line.slice(quoteEnd(line, marks) ?? quoteEnd(line))
const holdersBefore = (before: string): number => holdersEnd(`${before}|`)
function placedAt(state: EditorState, range: SelectionRange, written: string): Landing {
  const special = intoEmptyItem(state, range, written)
  if (special) return special
  const line = state.doc.lineAt(range.from)
  const end = state.doc.lineAt(range.to)
  const before = line.text.slice(0, range.from - line.from)
  const after = end.text.slice(range.to - end.from)
  const prefix = before.slice(0, holdersBefore(before))
  const lead = underOf(prefix)
  const gap = `\n${lead.trimEnd()}\n${lead}`
  const inFront = before.length === prefix.length
  const pastedDepth = inFront && quoteDepth(prefix) > 0 ? quoteDepth(written) : 0
  const nested = calloutEnd(unquoted(written, pastedDepth).trimStart()) ? 0 : pastedDepth
  const text = nested
    ? written
        .split('\n')
        .map((one) => unquoted(one, nested))
        .join('\n')
    : written
  const first = text.slice(0, text.indexOf('\n') + 1 || text.length).trimEnd()
  const whole = range.empty || !after.trim()
  const own = leadOf(prefix)
  if (inFront && whole && text.endsWith('\n') && own.marker && own.words === prefix.length && opensBlock(first)) {
    const outer = prefix.slice(0, own.indent)
    const depth = quoteDepth(text)
    const carried = depth > 0 && isItem(unquoted(text, depth).trimStart())
    const insert = (range.empty ? text : text.slice(0, -1))
      .split('\n')
      .map((one) => (carried ? unquoted(one, depth) : one))
      .map((one, at, all) => (one ? outer + one : at < all.length - 1 ? outer.trimEnd() : one))
      .join('\n')
    return {
      changes: { from: line.from, to: range.empty ? line.from : range.to, insert },
      range: EditorSelection.cursor(line.from + insert.length + (range.empty ? before.length : 0)),
    }
  }
  const kind = inFront && !opensBlock(first) ? sameKind(prefix) : null
  const held = (pasted: string) => {
    const [head = '', ...rest] = pasted.split('\n')
    const outer = kind ? underOf(kind.outer) : lead
    const base = kind ? siblingIndent(rest, kind.marks, outer.length) : null
    const led = (one: string) => (base !== null && one.startsWith(base) ? outer + one.slice(base.length) : lead + one)
    const beforeWords = (at: number) => at === rest.length - 1 && after.trim() !== '' && !ahead && !opens
    return [head, ...rest.map((one, at) => (one ? led(one) : beforeWords(at) ? lead : lead.trimEnd()))].join('\n')
  }
  const last = text.slice(text.lastIndexOf('\n') + 1)
  const opens = !inFront && opensBlock(first)
  const closes = after.trim() !== '' && closesBlock(last)
  const doc = state.doc
  const words = (number: number) => number >= 1 && number <= doc.lines && doc.line(number).text.trim() !== ''
  const inOwnTable = inTable(state, line.from)
  const apart = (number: number) => words(number) && !(inOwnTable && inTable(state, doc.line(number).from))
  const under =
    after.trim() === '' &&
    (last.startsWith('|') ? apart(end.number + 1) : takesLazy(last) && lazyLineBelow(state, end.number + 1))
      ? `\n${lead.trimEnd()}`
      : ''
  const over = inFront && !before && first.startsWith('|') && apart(line.number - 1) ? '\n' : ''
  const lazyTaker = (one: string) => takesLazy(one) || one.trimStart().startsWith('|')
  const ahead =
    !opens &&
    !closes &&
    text.endsWith('\n') &&
    after.trim() !== '' &&
    !lazyTaker(after) &&
    text.split('\n').some(lazyTaker)
      ? `\n${lead}`
      : ''
  const plain = !opens && !closes && !under && !over && !ahead
  if (!inFront && plain && (!lead || !text.includes('\n'))) return putIn(range, text)
  const from = opens ? line.from + before.trimEnd().length : range.from
  const to = closes ? range.to + (after.length - after.trimStart().length) : range.to
  const head = over + (opens ? gap : '') + held(text) + ahead
  return putIn({ from, to }, head, (closes || (opens && after.trim()) ? gap : '') + under)
}
export function plainly(state: EditorState, written: string): TransactionSpec {
  const text = withLineFeeds(written)
  return everywhere(state, (picked) => {
    const range = keptBreak(state, picked, text)
    return intoEmptyItem(state, range, text) ?? putIn(range, text)
  })
}
