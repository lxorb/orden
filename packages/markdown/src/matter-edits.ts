import { appliedEdits, type TextEdit } from './edits'
import { frontMatterBlock } from './front-matter'
import { pastQuote, valueEnd } from './front-matter-lines'
import { plainHolds, uncommented, unquoted } from './yaml'

interface Scalar {
  from: number
  to: number
  quote: "'" | '"' | null
  flow: boolean
}
const LINK = /\[\[[^[\]\n]*\]\]/y
const OPENS =
  /^([ \t]*(?:-[ \t]+)*)((?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#"'[{|>&*!%@`,-](?:[^:]|:(?=\S))*?)[ \t]*:[ \t]+)?/
function linkEnd(text: string, at: number): number {
  LINK.lastIndex = at
  return LINK.test(text) ? LINK.lastIndex : -1
}
function quotedAt(text: string, at: number, flow: boolean): Scalar | null {
  const quote = text[at]
  if (quote !== '"' && quote !== "'") return null
  const past = pastQuote(text, at)
  return past === -1 ? null : { from: at + 1, to: past - 1, quote, flow }
}
function flowScalars(text: string, open: number, stop: number, out: Scalar[]) {
  let at = open
  while (at < stop) {
    const one = text.charAt(at)
    if (one === '{') return
    if (/[\s,\]]/.test(one) || (one === '[' && linkEnd(text, at) === -1)) at++
    else {
      const quoted = quotedAt(text, at, true)
      let to = at
      while (to < stop && !/[,\]\n]/.test(text.charAt(to))) to = Math.max(linkEnd(text, to), to + 1)
      const said = uncommented(text.slice(at, to)).trimEnd()
      if (quoted ?? said) out.push(quoted ?? { from: at, to: at + said.length, quote: null, flow: true })
      at = quoted ? quoted.to + 1 : to
    }
  }
}
function scalarsOf(text: string): Scalar[] {
  const body = frontMatterBlock(text)?.body
  if (!body) return []
  const out: Scalar[] = []
  const rows: { from: number; line: string; indent: number }[] = []
  let start = body.from
  for (const line of text.slice(body.from, body.to).split('\n')) {
    const lead = line.length - line.trimStart().length
    if (line.trim() && line[lead] !== '#') rows.push({ from: start, line, indent: lead })
    start += line.length + 1
  }
  let past = 0
  let above = Infinity
  for (const [index, { from, line, indent }] of rows.entries()) {
    if (from < past || indent > above) continue
    above = Infinity
    const [opens = '', dashes = '', key] = OPENS.exec(line) ?? []
    const lead = opens.length
    const value = uncommented(line.slice(lead)).trimEnd()
    if (lead <= indent || !value) continue
    above = key ? dashes.length : indent
    const at = from + lead
    const quoted = quotedAt(text, at, false)
    const closes = value.startsWith('[') && linkEnd(text, at) === -1 ? valueEnd(text, at, body.to) : -1
    if (quoted) out.push(quoted)
    if (closes !== -1) flowScalars(text, at, closes, out)
    past = quoted?.to ?? closes
    if (past === -1 && !/^(?:[&*|>{]|!(?!\[\[))/.test(value) && (rows[index + 1]?.indent ?? 0) <= above)
      out.push({ from: at, to: at + value.length, quote: null, flow: false })
  }
  return out
}
function settled(text: string, { from, to, quote, flow }: Scalar, edits: readonly TextEdit[]): readonly TextEdit[] {
  const held = text.slice(from, to)
  const saying = (all: readonly TextEdit[]) =>
    appliedEdits(
      held,
      all.map((one) => ({ ...one, from: one.from - from, to: one.to - from })),
    )
  if (quote === null) {
    const words = saying(edits)
    if (!words || plainHolds(words, flow)) return edits
    return [{ from, to, insert: /["\\]/.test(words) ? `'${words.replace(/'/g, "''")}'` : `"${words}"` }]
  }
  const escaped = edits.map((one) => ({
    ...one,
    insert: quote === '"' ? one.insert.replace(/["\\]/g, (mark) => `\\${mark}`) : one.insert.replace(/'/g, "''"),
  }))
  if (escaped.every((one, at) => one.insert === edits[at]?.insert)) return edits
  const words = unquoted(`${quote}${saying(escaped)}${quote}`)
  const other = quote === '"' ? "'" : '"'
  const fits = quote === '"' ? !words.includes("'") && !held.includes('\\') : !/["\\]/.test(words)
  return fits ? [{ from: from - 1, to: to + 1, insert: `${other}${words}${other}` }] : escaped
}
export function matterEdits(text: string, edits: readonly TextEdit[]): TextEdit[] {
  const out: TextEdit[] = []
  const all = scalarsOf(text)
  for (const scalar of all) {
    const mine = edits.filter((one) => one.from >= scalar.from && one.to <= scalar.to)
    if (mine.length) out.push(...settled(text, scalar, mine))
  }
  const alone = edits.filter((one) => !all.some(({ from, to }) => one.from >= from && one.to <= to))
  return [...out, ...alone].sort((one, other) => one.from - other.from)
}
