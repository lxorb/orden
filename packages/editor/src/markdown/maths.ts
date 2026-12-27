import type { SyntaxNode } from '@lezer/common'
import { depthIn } from '../nodes'

export interface Maths {
  tex: string
  display: boolean
}
const LEADS: RegExp[] = []
function leadOf(depth: number): RegExp {
  LEADS[depth] ??= new RegExp(`\\n[ \\t]*(?:>[ \\t]?){0,${depth}}[ \\t]*`, 'g')
  return LEADS[depth]
}
export function mathsOf(read: (from: number, to: number) => string, node: SyntaxNode): Maths {
  const marks = node.getChildren('MathMark')
  const open = marks[0]
  const close = marks.length > 1 ? marks[marks.length - 1] : undefined
  const block = node.name === 'BlockMath'
  const written = read(open?.to ?? node.from, close?.from ?? node.to)
  const tex = written.includes('\n') ? written.replace(leadOf(depthIn('Blockquote', node)), '\n') : written
  if (!block) return { tex, display: open !== undefined && open.to - open.from === 2 }
  return { tex: tex.trim(), display: true }
}
