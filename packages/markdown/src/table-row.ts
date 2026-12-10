import type { Tokens, TokenizerObject } from 'marked'

export const DISPLAY_IN_LINE = /^\$\$(?![\s$])((?:\\[^\n]|[^\\\n$]|\$(?!\$))+?)(?<!\s)\$\$/
export const IN_LINE = /^\$(?!\s)((?:\\.|[^$\\])+?)(?<!\s)\$(?!\d)/
const sticky = (pattern: RegExp) => new RegExp(pattern.source.slice(1), 'y')
const DISPLAY_AT = sticky(DISPLAY_IN_LINE)
const IN_LINE_AT = sticky(IN_LINE)
function mathsEnd(row: string, at: number): number {
  for (const pattern of [DISPLAY_AT, IN_LINE_AT]) {
    pattern.lastIndex = at
    if (pattern.test(row)) return pattern.lastIndex
  }
  return -1
}
function codeEnd(row: string, at: number, size: number): number {
  for (let to = at + size; to < row.length; to++) {
    const one = row.charAt(to)
    if (one === '\\') to++
    else if (one === '|') return -1
    else if (one === '`') {
      let end = to
      while (row.charAt(end) === '`') end++
      if (end - to === size) return end
      to = end - 1
    }
  }
  return -1
}
export function cellBars(row: string, from = 0): number[] {
  const bars: number[] = []
  for (let at = from; at < row.length; at++) {
    const one = row.charAt(at)
    if (one === '\\') at++
    else if (one === '|') bars.push(at)
    else if (one === '`') {
      let run = at
      while (row.charAt(run) === '`') run++
      const end = codeEnd(row, at, run - at)
      at = (end === -1 ? run : end) - 1
    } else if (one === '$') {
      const end = mathsEnd(row, at)
      if (end !== -1) at = end - 1
    }
  }
  return bars
}
export function cellsOf(row: string): string[] {
  const cells: string[] = []
  let start = 0
  for (const bar of cellBars(row)) {
    cells.push(row.slice(start, bar))
    start = bar + 1
  }
  cells.push(row.slice(start))
  return cells
}
export const barsEscaped = (text: string): string =>
  cellBars(text).reduceRight((held, bar) => `${held.slice(0, bar)}\\${held.slice(bar)}`, text)
function rowCells(row: string, count = 0): string[] {
  const cells = cellsOf(row)
  if (!cells[0]?.trim()) cells.shift()
  if (cells.length && !cells.at(-1)?.trim()) cells.pop()
  if (count) {
    cells.splice(count)
    while (cells.length < count) cells.push('')
  }
  return cells.map((cell) => cell.trim().replace(/\\\|/g, '|'))
}
export const tablesKeepMaths: TokenizerObject = {
  table(src) {
    const { block, other } = this.rules
    const found = block.table.exec(src)
    if (!found?.[1] || !found[2] || !other.tableDelimiter.test(found[2])) return undefined
    const heads = rowCells(found[1])
    const marks = found[2].replace(other.tableAlignChars, '').split('|')
    if (heads.length !== marks.length) return undefined
    const align = marks.map((mark) =>
      other.tableAlignRight.test(mark)
        ? 'right'
        : other.tableAlignCenter.test(mark)
          ? 'center'
          : other.tableAlignLeft.test(mark)
            ? 'left'
            : null,
    )
    const cell = (text: string, at: number, header: boolean): Tokens.TableCell => ({
      text,
      tokens: this.lexer.inline(text),
      header,
      align: align[at] ?? null,
    })
    const rows = found[3]?.trim() ? found[3].replace(other.tableRowBlankLine, '').split('\n') : []
    return {
      type: 'table',
      raw: found[0].replace(/\n+$/, ''),
      header: heads.map((text, at) => cell(text, at, true)),
      align,
      rows: rows.map((row) => rowCells(row, heads.length).map((text, at) => cell(text, at, false))),
    }
  },
}
