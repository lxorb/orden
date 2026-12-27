import type { TextEdit } from './edits'
import { frontMatterLines } from './front-matter-lines'
import { writtenFlowItems, writtenListItem } from './yaml'

export interface Unit {
  from: number
  to: number
  text: string
  key: string | null
}
const FENCE = /^---[ \t]*\r?\n?$/
const KEY = /^([^\s#-][^\n]*?)[ \t]*:(?=\s|$)/
const UNDER = /^(?:[ \t]+\S|-(?:\s|$))/
const LINES = /[^\n]*\n|[^\n]+$/y
export const isFence = (text: string): boolean => FENCE.test(text)
export const isRow = (text: string): boolean => /^(?:\s|#|-\s)/.test(text) || KEY.test(text)
export function unitsIn(text: string, from: number, to: number, indent = ''): Unit[] {
  const out: Unit[] = []
  let blank = 0
  for (let at = from; at < to; at = LINES.lastIndex) {
    LINES.lastIndex = at
    const line = LINES.exec(text)?.[0]
    if (!line) break
    const said = line.startsWith(indent) ? line.slice(indent.length) : line
    const under = out.at(-1 - blank)
    if (UNDER.test(said) && under?.key) {
      under.to = at + line.length
      under.text = text.slice(under.from, under.to)
      out.length -= blank
      blank = 0
      continue
    }
    blank = line.trim() ? 0 : blank + 1
    out.push({ from: at, to: at + line.length, text: line, key: KEY.exec(said)?.[1]?.toLowerCase() ?? null })
  }
  return out
}
interface Lines {
  body: number
  close: number
  indent: string
}
interface Matter {
  open: string
  close: string
  indent: string
  to: number
  units: Unit[]
}
const opens = (text: string): boolean => /^\ufeff?---[ \t]*\r?\n/.test(text)
function unfinished(text: string, sure: boolean): Lines | null {
  if (!opens(text)) return null
  const body = text.indexOf('\n') + 1
  let [found, gap] = [sure, false]
  for (let at = body; ; at = LINES.lastIndex) {
    LINES.lastIndex = at
    const line = LINES.exec(text)?.[0]
    if (!line || (gap && !isFence(line) && !isRow(line))) return null
    if (isFence(line)) return found ? { body, close: at, indent: '' } : null
    found ||= KEY.test(line)
    gap = !line.trim()
  }
}
function matterOf(text: string, sure = false): Matter | null {
  const lines = frontMatterLines(text) ?? unfinished(text, sure)
  if (!lines) return null
  const end = text.indexOf('\n', lines.close)
  const to = end === -1 ? text.length : end + 1
  const units = unitsIn(text, lines.body, lines.close, lines.indent)
  return { open: text.slice(0, lines.body), close: text.slice(lines.close, to), indent: lines.indent, to, units }
}
interface List {
  lead: string
  items: string[]
  flow: boolean
}
function listOf(text: string): List | null {
  const lead = text.slice(0, text.search(/:(?=\s)/) + 1)
  const said = text.slice(lead.length)
  const items = said.trim() ? writtenFlowItems(said) : []
  if (items) return { lead, items, flow: !!said.trim() }
  const rows = said.trimEnd().split('\n')
  const under = rows.slice(1).map(writtenListItem)
  const read = under.filter((one) => one !== null)
  return rows[0]?.trim() || read.length < under.length ? null : { lead, items: read, flow: false }
}
export function metUnit(base: string | undefined, older: string, newer: string): string {
  if (newer === base || older === newer) return older
  if (older === base) return newer
  const [was, one, other] = [base === undefined ? null : listOf(base), listOf(older), listOf(newer)]
  if (!one || !other || (!one.items.length && !one.flow) || (!other.items.length && !other.flow)) return newer
  const items = [
    ...one.items.filter((item) => other.items.includes(item) || !was?.items.includes(item)),
    ...other.items.filter((item) => !one.items.includes(item) && !was?.items.includes(item)),
  ]
  const end = /\r?\n?$/.exec(newer)?.[0] ?? ''
  if (!items.length || (one.flow && other.flow)) return `${other.lead} [${items.join(', ')}]${end}`
  const row = /\n([ \t]*-[ \t]+)/.exec(other.flow ? older : newer)?.[1] ?? '  - '
  return `${other.lead}${end || '\n'}${items.map((item) => `${row}${item}`).join(end || '\n')}${end}`
}
function keyed(matter: Matter | null): Map<string, string> | null {
  const units = matter?.units.filter((unit) => unit.text.trim()) ?? []
  const held = new Map(units.map(({ key, text }) => [key ?? text, text]))
  return held.size === units.length ? held : null
}
function inOrder(first: Iterable<string>, other: Iterable<string>): string[] {
  const out = [...first]
  let next = out.length
  for (const key of [...other].reverse()) {
    const at = out.indexOf(key)
    if (at < 0) out.splice(next, 0, key)
    else next = at
  }
  return out
}
export interface Met {
  text: string
  ends: { base: number; older: number; newer: number }
  taken: boolean
}
export function metMatter(base: string, older: string, newer: string): Met | null {
  const was = matterOf(base)
  const [one, other] = [matterOf(older, !!was), matterOf(newer, !!was)]
  const said = (matter: Matter | null) => matter?.units.map((unit) => unit.text).join('')
  if (said(one) === said(was) || said(other) === said(was) || said(one) === said(other)) return null
  const unread = (text: string) => opens(text) || was?.units.some((unit) => unit.key && text.includes(unit.text))
  if ((!one && unread(older)) || (!other && unread(newer))) return null
  const [before, left, right] = [keyed(was), keyed(one), keyed(other)]
  const indents = new Set([one, other].flatMap((matter) => (matter ? [matter.indent] : [])))
  if (!before || !left || !right || indents.size > 1) return null
  const out: string[] = []
  let taken = false
  for (const key of inOrder(right.keys(), left.keys())) {
    const [held, mine, theirs] = [before.get(key), left.get(key), right.get(key)]
    if (mine !== undefined && theirs !== undefined) {
      const met = metUnit(held, mine, theirs)
      taken ||= met !== mine && mine !== held
      out.push(met)
    } else if (mine !== undefined ? mine !== held : theirs !== held) out.push(mine ?? theirs ?? '')
  }
  const fence = other ?? one ?? was
  const text = out.length && fence ? `${fence.open}${out.join('')}${fence.close}` : ''
  return { text, ends: { base: was?.to ?? 0, older: one?.to ?? 0, newer: other?.to ?? 0 }, taken }
}
export function wholeUnits(text: string, edits: readonly TextEdit[]): TextEdit[] {
  const matter = edits.length ? matterOf(text) : null
  if (!matter) return [...edits]
  const from = matter.open.length
  const last = matter.units.at(-1)?.to ?? from
  const units = [{ from: 0, to: from }, ...matter.units, { from: last, to: matter.to }]
  const out: TextEdit[] = []
  for (const edit of edits) {
    let { from, to, insert } = edit
    const start = units.find((one) => one.from <= from && from < one.to)?.from ?? from
    insert = text.slice(start, from) + insert
    from = start
    const over = units.find((one) => one.from < to && to < one.to)
    const next = units.find((one) => one.from === to)
    const end = over ? over.to : next && insert && !insert.endsWith('\n') ? next.to : to
    insert += text.slice(to, end)
    to = end
    const before = out.at(-1)
    if (before && edit.from < before.to) {
      before.insert = before.insert.slice(0, before.insert.length - (before.to - edit.from)) + edit.insert
      before.insert += text.slice(edit.to, Math.max(before.to, to))
      before.to = Math.max(before.to, to)
    } else out.push({ from, to, insert })
  }
  return out
}
