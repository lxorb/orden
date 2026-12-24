const MAYBE = [',', ';', '\t'] as const
const SEP = /^"?sep=(.)"?[^\S\r\n]*(\r\n|\r|\n|$)/i
export const readCsv = (text: string): string[][] => parsed(text).rows
function parsed(text: string): { rows: string[][]; delimiter: string } {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const said = SEP.exec(body)
  if (said) {
    const delimiter = said[1] ?? ','
    return { rows: rows(body.slice(said[0].length), delimiter), delimiter }
  }
  const delimiter = delimiterOf(body)
  return { rows: rows(body, delimiter), delimiter }
}
export function delimiterOf(text: string): string {
  const first = firstLine(text)
  let best = ','
  let most = 0
  for (const one of MAYBE) {
    const cells = rows(first, one)[0]?.length ?? 0
    if (cells > most) {
      most = cells
      best = one
    }
  }
  return best
}
const LINE = /(?:[^"\r\n]+|"[^"]*(?:"|$))+/g
function firstLine(text: string): string {
  for (const [line] of text.matchAll(LINE)) if (/[^,;\t\s"]/.test(line)) return line
  return ''
}
function rows(text: string, delimiter: string): string[][] {
  const stop = `\\u{${(delimiter.codePointAt(0) ?? 0).toString(16)}}`
  const cell = new RegExp(`(?:"([^"]*(?:""[^"]*)*)"(?!"))?([^${stop}\\r\\n]*)(${stop}|\\r\\n?|\\n|$)`, 'guy')
  const out: string[][] = []
  let row: string[] = []
  for (const [, quoted = '', plain = '', end = ''] of text.matchAll(cell)) {
    const value = quoted.replaceAll('""', '"') + plain
    if (end || value || row.length) row.push(value)
    if (end === delimiter) continue
    if (row.length) out.push(row)
    row = []
    if (!end) break
  }
  return out
}
export function recordsOf(text: string): { columns: string[]; rows: Record<string, string>[] } {
  const { rows: read, delimiter } = parsed(text)
  const table = read.slice(
    Math.max(
      0,
      read.findIndex((line) => line.some((cell) => cell.trim())),
    ),
  )
  const head = table[0]
  if (!head) return { columns: [], rows: [] }
  const seen = new Set<string>()
  const free = (name: string) => {
    let one = name
    for (let step = 2; seen.has(one.toLowerCase()); step += 1) one = `${name} ${step}`
    seen.add(one.toLowerCase())
    return one
  }
  const named = head.map((one) => (one.trim() ? free(one.trim()) : ''))
  const columns = named.map((name, at) =>
    name || !table.slice(1).some((line) => line[at]?.trim()) ? name : free(`Column ${at + 1}`),
  )
  const found: Record<string, string>[] = []
  for (const line of table.slice(1)) {
    if (line.every((cell) => !cell.trim())) continue
    const record: Record<string, string> = {}
    for (const [at, column] of columns.entries()) if (column) record[column] = line[at] ?? ''
    const over = line.slice(columns.length)
    while (over.length && !over[over.length - 1]?.trim()) over.pop()
    const last = columns[columns.length - 1]
    if (over.length && last) record[last] = [record[last] ?? '', ...over].join(delimiter)
    found.push(record)
  }
  return { columns: columns.filter(Boolean), rows: found }
}
