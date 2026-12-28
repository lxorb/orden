import { GFM, parser } from '@lezer/markdown'
import type { SyntaxNodeRef } from '@lezer/common'
import { NoSetextHeadings } from '@orden/markdown/grammar'
import { holdersEnd, quoteEnd } from '@orden/markdown/lead'
import { ordenMarkdownExtensions } from './extensions'

export interface SetextEdit {
  from: number
  to: number
  insert: string
}
const underlines = (line: string): boolean => /^(?:=+|-+)\s*$/.test(line.slice(holdersEnd(line)))
const withSetext = parser.configure([GFM, ...ordenMarkdownExtensions.filter((one) => one !== NoSetextHeadings)])
const LEVEL: Readonly<Record<string, number>> = { SetextHeading1: 1, SetextHeading2: 2 }
function words(text: string, node: SyntaxNodeRef): string {
  const written = text.slice(node.from, node.to).split('\n')
  written.pop()
  return written
    .map((line, at) => (at === 0 ? line : line.slice(quoteEnd(line))).trim())
    .filter(Boolean)
    .join(' ')
    .replace(/(^|[ \t])(#+)[ \t]*$/, (_, space: string, hashes: string) => `${space}\\${hashes}`)
}
export function setextEdits(text: string): SetextEdit[] {
  if (!text.split('\n').some(underlines)) return []
  const edits: SetextEdit[] = []
  withSetext.parse(text).iterate({
    enter: (node) => {
      const level = LEVEL[node.name]
      if (!level) return true
      if (level === 2 && /^[ \t>]*-[ \t]*$/.test(text.slice(text.lastIndexOf('\n', node.to - 1) + 1, node.to))) {
        return false
      }
      const said = words(text, node)
      if (said) edits.push({ from: node.from, to: node.to, insert: `${'#'.repeat(level)} ${said}` })
      return false
    },
  })
  return edits
}
