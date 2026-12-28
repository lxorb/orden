import { rowsOf } from '@orden/markdown/links'

interface DrawnFence {
  words: string
  from: number
  to: number
  margin: boolean
}
export function drawnFences(text: string): DrawnFence[] {
  const rows = rowsOf(text)
  return rows.flatMap(({ code, line, text: opener }) => {
    if (code?.language !== 'base' || code.first !== line) return []
    const prefix = opener.search(/[`~]/)
    const inside = rows.filter((row) => row.code === code && row.line > line).slice(0, -1)
    const from = rows[line + 1]?.from ?? text.length
    const lead = new RegExp(`^[ \\t>]{0,${prefix}}`)
    const words = inside.map((row) => (prefix ? row.text.replace(lead, '') : row.text)).join('\n')
    return [{ words, from, to: rows[line + 1 + inside.length]?.from ?? text.length, margin: prefix === 0 }]
  })
}
