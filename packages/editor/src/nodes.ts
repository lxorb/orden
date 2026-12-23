import { syntaxTree } from '@codemirror/language'
import type { EditorState, SelectionRange } from '@codemirror/state'
import type { SyntaxNode } from '@lezer/common'

export const LISTS: ReadonlySet<string> = new Set(['BulletList', 'OrderedList'])
const MARKED = ['Emphasis', 'Strikethrough', 'Subscript', 'Superscript', 'Highlight']
export const RUNS: ReadonlySet<string> = new Set([...MARKED, 'StrongEmphasis'])
export const RUN_MARKS: ReadonlySet<string> = new Set(MARKED.map((name) => `${name}Mark`))
export const loneCaret = ({ selection: { ranges, main } }: EditorState): SelectionRange | null =>
  ranges.length === 1 && main.empty ? main : null
export function* enclosing(node: SyntaxNode): Generator<SyntaxNode> {
  for (let found: SyntaxNode | null = node; found; found = found.parent) yield found
}
export const nodesAt = (state: EditorState, pos: number, side: -1 | 0 | 1 = 0): Generator<SyntaxNode> =>
  enclosing(syntaxTree(state).resolveInner(pos, side))
export const topBlockAt = (state: EditorState, pos: number, side: -1 | 1): SyntaxNode | null =>
  [...nodesAt(state, pos, side)].at(-2) ?? null
export const depthIn = (name: string, node: SyntaxNode): number =>
  [...enclosing(node)].filter((found) => found.name === name).length
export function enclosingNamed(node: SyntaxNode, wanted: ReadonlySet<string> | string): SyntaxNode | null {
  for (const found of enclosing(node)) {
    const hit = typeof wanted === 'string' ? found.name === wanted : wanted.has(found.name)
    if (hit) return found
  }
  return null
}
export const labelKey = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase().toUpperCase()
export function linkAddress(node: SyntaxNode): SyntaxNode | null {
  const opening = node.getChildren('LinkMark')[2]
  if (!opening) return null
  return node.getChildren('URL').find((url) => url.from >= opening.to) ?? null
}
export function linkBrackets(node: SyntaxNode): { open: SyntaxNode; close: SyntaxNode } | null {
  const [open, close] = node.getChildren('LinkMark')
  if (!open || !close || open.from !== node.from) return null
  return { open, close }
}
