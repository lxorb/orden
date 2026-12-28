export function cellBars(row: string, from = 0): number[] {
  const bars: number[] = []
  for (let at = from; at < row.length; at++) {
    const one = row.charAt(at)
    if (one === '\\') at++
    else if (one === '|') bars.push(at)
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
export function rowCells(row: string, count = 0): string[] {
  const cells = cellsOf(row)
  if (!cells[0]?.trim()) cells.shift()
  if (cells.length && !cells.at(-1)?.trim()) cells.pop()
  if (count) {
    cells.splice(count)
    while (cells.length < count) cells.push('')
  }
  return cells.map((cell) => cell.trim().replace(/\\\|/g, '|'))
}
const DIVIDER = /^\|?(?:\s*:?-+:?\s*\|)+(?:\s*:?-+:?)?$/
export const columnsOf = (row: string): number => (cellBars(row).length ? rowCells(row).length : 0)
export const opensTable = (head: string, below: string): boolean =>
  DIVIDER.test(below.trim()) && columnsOf(head) === columnsOf(below)
