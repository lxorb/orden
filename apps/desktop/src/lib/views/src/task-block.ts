import { childrenOf, lineOfTask, linesOf } from '@orden/bases'
import { changedTask } from '@orden/markdown/task-edits'
import { readTask } from '@orden/markdown/task-line'

interface Anchor {
  line: number
  hash: string
}
function copiedLine(line: string): string {
  const unblocked = line.replace(/[ \t]\^[\w-]+[ \t]*$/, '')
  return readTask(unblocked)?.id === undefined ? unblocked : changedTask(unblocked, { id: null })
}
function blockChanged(text: string, anchor: Anchor, change: (block: string[]) => string[]): string | null {
  const at = lineOfTask(text, anchor)
  if (!at) return null
  const lines = text.split('\n')
  const end = at.line + 1 + childrenOf(linesOf(text), at.line).length
  return [...lines.slice(0, at.line), ...change(lines.slice(at.line, end)), ...lines.slice(end)].join('\n')
}
export const withoutTask = (text: string, anchor: Anchor): string | null => blockChanged(text, anchor, () => [])
export const duplicatedTask = (text: string, anchor: Anchor): string | null =>
  blockChanged(text, anchor, (block) => [...block, ...block.map(copiedLine)])
