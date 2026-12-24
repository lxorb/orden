import type { TextEdit } from './edits'
import { frontMatterLines, pastKey } from './front-matter-lines'

export interface Span {
  from: number
  to: number
}
export function trimmed(text: string, { from, to }: Span): Span {
  while (from < to && /\s/.test(text.charAt(from))) from++
  while (from < to && /\s/.test(text.charAt(to - 1))) to--
  return { from, to }
}
export function inMatter(text: string, { from, to }: Span): boolean {
  const matter = frontMatterLines(text)
  return !!matter && from >= matter.body && to <= matter.close
}
export function valueAt(text: string, { from, to }: Span, insert = ''): Span | null {
  const changed = text.slice(from, to) + insert
  if (changed.includes('\n') || !inMatter(text, { from, to: to + 1 })) return null
  const start = text.lastIndexOf('\n', from - 1) + 1
  const line = text.slice(start, text.indexOf('\n', to))
  const lead = /^\s*(?:-\s+)?/.exec(line)?.[0] ?? ''
  const key = pastKey(line, lead.length)
  if (key === -1 && !lead.includes('-')) return null
  const value = { from: start + (key === -1 ? lead.length : key), to: start + line.length }
  if (from < value.from) return null
  const whole = trimmed(text, value)
  const said = { from: Math.min(from, whole.from), to: Math.max(to, whole.to) }
  if (text[whole.from] !== '[' || (from <= whole.from && to >= whole.to)) return said
  if (/[[\],]/.test(changed)) return null
  const before = Math.max(text.lastIndexOf('[', from - 1), text.lastIndexOf(',', from - 1)) + 1
  const after = text.slice(to, value.to).search(/[\],]/)
  if (before <= whole.from || after === -1) return null
  const item = trimmed(text, { from: before, to: to + after })
  return { from: Math.min(from, item.from), to: Math.max(to, item.to) }
}
export function wholeValues(text: string, edits: readonly TextEdit[]): TextEdit[] {
  const out: TextEdit[] = []
  for (const edit of edits) {
    const value = valueAt(text, edit, edit.insert)
    const last = out.at(-1)
    if (last && edit.from < last.to) {
      last.insert = last.insert.slice(0, last.insert.length - last.to + edit.from) + edit.insert
      last.insert += text.slice(edit.to, last.to)
      last.to = Math.max(last.to, edit.to)
    } else if (value) {
      const from = Math.max(value.from, last?.to ?? 0)
      out.push({
        from,
        to: value.to,
        insert: text.slice(from, edit.from) + edit.insert + text.slice(edit.to, value.to),
      })
    } else out.push(edit)
  }
  return out
}
