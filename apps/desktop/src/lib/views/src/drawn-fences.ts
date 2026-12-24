import { rowsOf } from '@orden/markdown/links'

interface DrawnFence {
  words: string
  from: number
  to: number
  margin: boolean
}
const OPENS_BASE = /^(.*?)(?:`{3,}|~{3,})[ \t]*base(?:\s|$)/
export function drawnFences(text: string): DrawnFence[] {
  const rows = rowsOf(text)
  return rows.flatMap(({ code, line, text: opener }) => {
    const prefix = code?.fenced && code.first === line ? OPENS_BASE.exec(opener)?.[1]?.length : undefined
    if (prefix === undefined) return []
    const inside = rows.filter((row) => row.code === code && row.line > line && row.from < text.length)
    if (code?.closed) inside.pop()
    const from = rows[line + 1]?.from ?? text.length
    const lead = new RegExp(`^[ \\t>]{0,${prefix}}`)
    const words = inside.map((row) => (prefix ? row.text.replace(lead, '') : row.text)).join('\n')
    return [{ words, from, to: rows[line + 1 + inside.length]?.from ?? text.length, margin: prefix === 0 }]
  })
}
