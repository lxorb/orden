import { indentOf } from '@orden/markdown/lead'
import { readTask } from '@orden/markdown/task-line'

export function taskHash(text: string): string {
  const said = text.normalize('NFC')
  let hash = 0x811c9dc5
  for (let at = 0; at < said.length; at++) {
    hash ^= said.charCodeAt(at)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}
export interface NoteLine {
  text: string
  from: number
}
let lastRead: { note: string; lines: readonly NoteLine[] } | null = null
export function linesOf(note: string): readonly NoteLine[] {
  if (lastRead?.note === note) return lastRead.lines
  let from = 0
  const lines = note.split('\n').map((text) => {
    const line = { text: text.replace(/\r$/, ''), from }
    from += text.length + 1
    return line
  })
  lastRead = { note, lines }
  return lines
}
export function lineOfTask(
  note: string,
  anchor: { line: number; hash: string },
): { line: number; from: number; to: number } | null {
  const lines = linesOf(note)
  for (let distance = 0; distance < lines.length; distance++) {
    for (const line of [anchor.line - distance, anchor.line + distance]) {
      const { text = '', from = 0 } = lines[line] ?? {}
      const task = readTask(text)
      if (task && taskHash(task.text) === anchor.hash) return { line, from, to: from + text.length }
    }
  }
  return null
}
export function childrenOf(lines: readonly NoteLine[], at: number): readonly NoteLine[] {
  const own = indentOf(lines[at]?.text ?? '')
  let end = at + 1
  for (let index = end; index < lines.length; index++) {
    const text = lines[index]?.text ?? ''
    if (!text.trim()) continue
    if (indentOf(text) <= own) break
    end = index + 1
  }
  return lines.slice(at + 1, end)
}
