import { appliedEdits, type TextEdit } from './edits'
import { frontMatterBlock } from './front-matter'
import { pastKey, pastQuote } from './front-matter-lines'
import { plainHolds, uncommented } from './yaml'

interface Scalar {
  from: number
  to: number
  quote: "'" | '"' | null
  flow: boolean
}
const ADDRESS = String.raw`\((?:[^()\n]|\([^()\n]*\))*\)`
const LINK = String.raw`!?\[(?:\[[^[\]\n]*\]\]|(?:[^[\]\n]|\[[^[\]\n]*\]${ADDRESS})*\]${ADDRESS})`
const PLAIN = new RegExp(String.raw`(?!["'&*|>{}#[\]!]|- )|(?=${LINK}|\[\[[^[\]\n]*$)`, 'my')
const ITEM = new RegExp(String.raw`(?:${LINK}|(?!(?<=\s)#)[^,[\]{}\n])+`, 'y')
const DASHES = /[ \t]*(?:-[ \t]+)*/y
const ENDS = /[ \t]*(?:\r?(?:\n|$)|(?<=[ \t])#)/y
const ENDS_ITEM = /\s*(?:[,\]]|(?<=\s)#)/y
function past(pattern: RegExp, text: string, at: number): number {
  pattern.lastIndex = at
  return pattern.test(text) ? pattern.lastIndex : -1
}
function quotedAt(text: string, at: number, ends: RegExp): Scalar | null {
  const quote = text[at]
  if (quote !== '"' && quote !== "'") return null
  const end = pastQuote(text, at)
  if (end === -1 || past(ends, text, end) === -1) return null
  return { from: at + 1, to: end - 1, quote, flow: ends === ENDS_ITEM }
}
function flowScalars(text: string, open: number): Scalar[] | null {
  const items: Scalar[] = []
  let within = ''
  let starts = false
  for (let at = open; at < text.length;) {
    const one = text.charAt(at)
    const quoted = quotedAt(text, at, ENDS_ITEM)
    const end = quoted ? quoted.to + 1 : past(ITEM, text, at)
    if (one === '#' && /\s/.test(text.charAt(at - 1))) {
      const line = text.indexOf('\n', at)
      at = line === -1 ? text.length : line
    } else if (one === ',' || !one.trim()) {
      starts ||= one === ','
      at++
    } else if (end !== -1) {
      const plain = past(PLAIN, text, at) !== -1 && past(ENDS_ITEM, text, end) !== -1
      const to = at + text.slice(at, end).trimEnd().length
      if (starts && within.endsWith('[') && (quoted || plain))
        items.push(quoted ?? { from: at, to, quote: null, flow: true })
      starts = false
      at = end
    } else {
      starts = one === '[' || one === '{'
      within = starts ? within + one : within.slice(0, -1)
      at++
      if (!within) return past(ENDS, text, at) === -1 ? [] : items
    }
  }
  return null
}
function scalarsOf(source: string): Scalar[] {
  const body = frontMatterBlock(source)?.body
  if (!body) return []
  const text = source.slice(0, body.to)
  const out: Scalar[] = []
  const rows: { from: number; line: string; indent: number }[] = []
  let start = body.from
  for (const line of text.slice(body.from).split('\n')) {
    const indent = line.length - line.trimStart().length
    if (line.trim() && line[indent] !== '#') rows.push({ from: start, line, indent })
    start += line.length + 1
  }
  let above = Infinity
  let closes = true
  for (const [index, { from, line, indent }] of rows.entries()) {
    if (indent > above || from < (out.at(-1)?.to ?? 0)) continue
    above = Infinity
    const dashes = past(DASHES, line, 0)
    const key = pastKey(line, dashes)
    const lead = key === -1 ? dashes : key + line.slice(key).length - line.slice(key).trimStart().length
    const value = uncommented(line.slice(lead)).trimEnd()
    if (lead <= indent || !value) continue
    above = key === -1 ? indent : dashes
    const at = from + lead
    const quoted = quotedAt(text, at, ENDS)
    if (quoted) out.push(quoted)
    else if (past(PLAIN, text, at) !== -1) {
      if ((rows[index + 1]?.indent ?? 0) <= above)
        out.push({ from: at, to: at + value.length, quote: null, flow: false })
    } else if (value.startsWith('[') && closes) {
      const items = flowScalars(text, at)
      if (items) out.push(...items)
      else closes = false
    }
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
  const words = quote === '"' ? saying(edits) : saying(escaped).replace(/''/g, "'")
  const other = quote === '"' ? "'" : '"'
  const fits = quote === '"' ? !words.includes("'") && !held.includes('\\') : !/["\\]/.test(words)
  return fits ? [{ from: from - 1, to: to + 1, insert: `${other}${words}${other}` }] : escaped
}
export function matterEdits(text: string, given: readonly TextEdit[]): TextEdit[] {
  const edits = [...given].sort((one, other) => one.from - other.from)
  const out: TextEdit[] = []
  const all = scalarsOf(text)
  for (const scalar of all) {
    const mine = edits.filter((one) => one.from >= scalar.from && one.to <= scalar.to)
    if (mine.length) out.push(...settled(text, scalar, mine))
  }
  const alone = edits.filter((one) => !all.some(({ from, to }) => one.from >= from && one.to <= to))
  return [...out, ...alone].sort((one, other) => one.from - other.from)
}
