import { sought } from '@orden/markdown/sought'
import type { Canvas } from '@orden/markdown/canvas'

export interface Found {
  id: string
}
function flattened(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}
export function matches(canvas: Canvas, term: string): Found[] {
  const wanted = sought(flattened(term))
  if (!wanted) return []
  const found: Found[] = []
  const meet = (id: string, text: string) => {
    if (sought(flattened(text)).includes(wanted)) found.push({ id })
  }
  for (const node of canvas.nodes) meet(node.id, saysOf(node))
  for (const edge of canvas.edges) if (edge.label) meet(edge.id, edge.label)
  return found
}
function saysOf(node: Canvas['nodes'][number]): string {
  switch (node.type) {
    case 'text':
      return node.text
    case 'file':
      return node.file
    case 'link':
      return node.url
    case 'group':
      return node.label ?? ''
    case 'shape':
      return node.text ?? ''
    case 'page':
      return ''
  }
}
