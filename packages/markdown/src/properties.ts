import { frontMatterBlock, isPropertyName } from './front-matter'
import { isQuoted, uncommented, unquoted, writtenFlowItems, writtenListItem } from './yaml'

export type PropertyKind = 'text' | 'list' | 'number' | 'date' | 'checkbox' | 'map'
export interface Property {
  key: string
  kind: PropertyKind
  value: string
  items: string[]
  quoted?: true
  quotedItems?: boolean[]
  writtenItems?: string[]
  from: number
  to: number
}
const KEY = /^([^\s#-].*?)[ \t]*:(?=[ \t]|$)([^\n]*)$/
const NESTED = /^[ \t]+([^\s#-].*?)[ \t]*:(?=[ \t]|$)[ \t]*([^\n]*)$/
function keyed(pattern: RegExp, text: string): RegExpExecArray | null {
  const found = pattern.exec(text)
  return found && isPropertyName(found[1] ?? '') ? found : null
}
const YES_NO = /^(true|false)$/i
const NUMBER = /^-?\d+(?:\.\d+)?$/
const DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/
const MOST_KEYS = 64
function kindOf(value: string, quoted: boolean): PropertyKind {
  if (quoted) return DATE.test(value) ? 'date' : 'text'
  if (YES_NO.test(value)) return 'checkbox'
  if (NUMBER.test(value)) return 'number'
  if (DATE.test(value)) return 'date'
  return 'text'
}
function linesOf(
  source: string,
  from: number,
  to: number,
  indent: string,
): { text: string; from: number; to: number }[] {
  const out: { text: string; from: number; to: number }[] = []
  let at = from
  while (at < to) {
    const end = source.indexOf('\n', at)
    const stop = end === -1 || end > to ? to : end
    const start = source.startsWith(indent, at) ? at + indent.length : at
    const text = source.slice(start, stop).replace(/\r$/, '')
    out.push({ text, from: start, to: start + text.length })
    if (end === -1) break
    at = end + 1
  }
  return out
}
export function readProperties(source: string): Property[] | null {
  const block = frontMatterBlock(source)
  if (!block) return null
  const lines = linesOf(source, block.body.from, block.body.to, block.indent)
  const out: Property[] = []
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]
    if (!line || line.text.trim() === '') continue
    if (line.text.trimStart().startsWith('#')) return null
    const found = keyed(KEY, line.text)
    if (!found) return null
    if (out.length >= MOST_KEYS) return null
    const key = found[1] ?? ''
    const written = (found[2] ?? '').trim()
    if (uncommented(written) !== written) return null
    const listed = writtenFlowItems(written)
    if (listed !== null) {
      out.push({
        key,
        kind: 'list',
        value: '',
        items: listed.map(unquoted),
        ...quotes(listed, true),
        from: line.from,
        to: line.to,
      })
      continue
    }
    if (written) {
      const value = unquoted(written)
      const quoted = isQuoted(written)
      out.push({
        key,
        kind: kindOf(value, quoted),
        value,
        items: [],
        ...(quoted ? { quoted } : {}),
        from: line.from,
        to: line.to,
      })
      continue
    }
    const items: string[] = []
    const writtenItems: string[] = []
    let mapped = false
    let last = line.to
    while (at + 1 < lines.length) {
      const next = lines[at + 1]
      if (!next) break
      if (next.text.trim() === '') break
      const item = writtenListItem(next.text)
      const indented = next.text.startsWith(' ') || next.text.startsWith('\t')
      if (item === null && !indented) break
      const pair = item === null ? keyed(NESTED, next.text) : null
      if (item === null && !pair) return null
      if (item !== null && mapped) return null
      if (pair && items.length && !mapped) return null
      if (item !== null) {
        items.push(unquoted(item))
        writtenItems.push(item)
      } else {
        mapped = true
        items.push(`${pair?.[1] ?? ''}: ${unquoted(pair?.[2] ?? '')}`.trim())
        writtenItems.push(pair?.[2] ?? '')
      }
      last = next.to
      at++
    }
    out.push({
      key,
      kind: mapped ? 'map' : items.length ? 'list' : 'text',
      value: '',
      items,
      ...quotes(writtenItems, !mapped),
      from: line.from,
      to: last,
    })
  }
  return out
}
export function keyCalled(rows: readonly Property[], key: string): Property | undefined {
  const wanted = key.toLowerCase()
  return rows.find((one) => one.key === key) ?? rows.find((one) => one.key.toLowerCase() === wanted)
}
function quotes(written: readonly string[], list: boolean): { quotedItems?: boolean[]; writtenItems?: string[] } {
  const quoted = written.map(isQuoted)
  if (!quoted.includes(true)) return {}
  return list ? { quotedItems: quoted, writtenItems: [...written] } : { quotedItems: quoted }
}
