import type { TextEdit } from './edits'
import { frontMatterLines } from './front-matter-lines'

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
export interface Matter {
  open: string
  close: string
  indent: string
  to: number
  units: Unit[]
}
export const opens = (text: string): boolean => /^\ufeff?---[ \t]*\r?\n/.test(text)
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
export function matterOf(text: string, sure = false): Matter | null {
  const lines = frontMatterLines(text) ?? unfinished(text, sure)
  if (!lines) return null
  const end = text.indexOf('\n', lines.close)
  const to = end === -1 ? text.length : end + 1
  const units = unitsIn(text, lines.body, lines.close, lines.indent)
  return { open: text.slice(0, lines.body), close: text.slice(lines.close, to), indent: lines.indent, to, units }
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
