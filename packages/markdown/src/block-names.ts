import { endingOf } from './edits'
import { offsetAt } from './lead'
import {
  blockIdOf,
  isHeading,
  itemLines,
  layoutOf,
  LIST_ITEM,
  openFenceIn,
  ownLine,
  quoteAround,
  type Row,
  rowsOf,
} from './links'

const RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|=+[ \t]*)$/u
const TABLE_RULE = /^[\s|:-]*-[\s|:-]*$/u
function nameStandsApart(run: readonly Row[]): boolean {
  const last = run.at(-1)?.text.trimEnd() ?? ''
  if (run.at(-1)?.code) return true
  if (/^ {0,3}(?:\||\$\$|<)/u.test(last) || /(?:\||\$\$|>)$/u.test(last) || RULE.test(last)) {
    return true
  }
  return run.some((row) => row.text.includes('|') && TABLE_RULE.test(row.text))
}
const listed = (row: Row | undefined): boolean => !!row && !row.code && LIST_ITEM.test(row.text)
function endOf(rows: readonly Row[], line: number): number {
  const { held: blocks, goesOn, runOf, quoted } = layoutOf(rows)
  const held = blocks.get(line)
  if (held?.first === line) return held.last
  const quote = quoteAround(rows, line)
  if (quote) return quote.last
  let end = line
  for (;;) {
    const next = rows[end + 1]
    if (!next) return end
    if (rows[end]?.code) {
      if (!next.code || runOf[end + 1] !== runOf[end] || !goesOn[end + 1]) return end
    } else if (
      blocks.has(end + 1) ||
      (!quoted[end] && quoted[end + 1]) ||
      next.code ||
      !next.text.trim() ||
      listed(next) ||
      isHeading(next.text)
    ) {
      return end
    }
    end++
  }
}
export function namedBlock(source: string, line: number, id: () => string): { id: string; source: string } | null {
  const rows = rowsOf(source)
  const row = rows[line]
  if (!row || row.matter) return null
  const { held: blocks, listWidth } = layoutOf(rows)
  const plain = !row.code && !blocks.has(line)
  if (plain && isHeading(row.text)) return null
  const item = itemLines(rows, line)
  if (item && ((plain && listed(row)) || item.first !== line)) {
    const words = rows.slice(item.first, itemWordsEnd(rows, item) + 1)
    const had = words.map((one) => blockIdOf(one.text)).find((one) => one !== null)
    return had ? { id: had, source } : tagged(source, words.at(-1) ?? row, id())
  }
  const from = blocks.get(line)?.first ?? quoteAround(rows, line)?.first ?? line
  const end = endOf(rows, from)
  if (openFenceIn(rows, from, end)) return null
  const last = rows[end] ?? row
  const under = rows.slice(end + 1).find((one) => one.text.trim())
  const had =
    (under && !under.code && ownLine(under.text) ? blockIdOf(under.text) : null) ??
    (last.code ? last.fenceName : blockIdOf(last.text))
  if (had) return { id: had, source }
  const name = id()
  if (!nameStandsApart(rows.slice(from, end + 1))) return tagged(source, last, name)
  const below = rows[end + 1]
  const first = rows[from]?.text ?? ''
  const indent = first.slice(0, offsetAt(first, listWidth[from] ?? 0))
  const joins = (below?.text.trim() ?? '') === '' || (indent !== '' && listed(below))
  const ending = endingOf(source)
  const at = textEnd(last)
  const insert = `${ending}${ending}${indent}^${name}${joins ? '' : ending}`
  return { id: name, source: source.slice(0, at) + insert + source.slice(at) }
}
const textEnd = (row: Row): number => row.from + row.text.length - (row.text.endsWith('\r') ? 1 : 0)
function tagged(source: string, row: Row, name: string): { id: string; source: string } {
  const words = row.from + row.text.trimEnd().length
  return { id: name, source: `${source.slice(0, words)} ^${name}${source.slice(textEnd(row))}` }
}
function itemWordsEnd(rows: readonly Row[], item: { first: number; last: number }): number {
  const { held } = layoutOf(rows)
  const goesOn = (row: Row): boolean => {
    const words = row.text.trim()
    return (
      !!words &&
      !listed(row) &&
      !row.code &&
      !held.has(row.line) &&
      !isHeading(words) &&
      !/^[|>]/u.test(words) &&
      !RULE.test(words)
    )
  }
  const stop = rows.slice(item.first + 1, item.last + 1).find((row) => !goesOn(row))
  return stop ? stop.line - 1 : item.last
}
