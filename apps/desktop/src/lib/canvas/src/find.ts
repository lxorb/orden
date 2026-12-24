import type { Canvas, CanvasNode } from '@orden/markdown/canvas'
import { sought } from '@orden/markdown/words'

const flattened = (text: string): string => sought(text.replace(/\s+/g, ' ').trim())
export function matches({ nodes, edges }: Canvas, term: string): string[] {
  const wanted = flattened(term)
  if (!wanted) return []
  const says = (text: string | undefined) => text !== undefined && flattened(text).includes(wanted)
  const found = [...nodes.filter((node) => says(saysOf(node))), ...edges.filter((edge) => says(edge.label))]
  return found.map((one) => one.id)
}
function saysOf(node: CanvasNode): string | undefined {
  switch (node.type) {
    case 'text':
    case 'shape':
      return node.text
    case 'file':
      return node.file
    case 'link':
      return node.url
    case 'group':
      return node.label
    case 'page':
      return undefined
  }
}
