import type { Into, Reach } from '@orden/contracts'
import type { CanvasNode } from '@orden/markdown/canvas'
import type { PaperAt } from '../../pdf/src/api'
import { fileShown, pageOfFile } from './render'

export type Faces = ReadonlyMap<string, string>
function paperOf(node: CanvasNode): { file: string; page: number } | null {
  if (node.type === 'file') return { file: node.file, page: pageOfFile(node) }
  if (node.type === 'page' && node.file) return { file: node.file, page: node.page ?? 1 }
  return null
}
export function faceOf(node: CanvasNode): string {
  const paper = paperOf(node)
  return paper ? `${node.type}\n${String(paper.page)}\n${paper.file}` : ''
}
interface OnPlane {
  path: Into
  root: string | null
}
export async function pdfFaces(
  nodes: readonly CanvasNode[],
  { path: note, root }: OnPlane,
  reach: Reach,
): Promise<Faces> {
  const wanted = new Map(
    nodes.flatMap((node) => {
      const paper = paperOf(node)
      return paper && fileShown(paper.file) === 'pdf'
        ? [[faceOf(node), { ...paper, card: node.type === 'file' }] as const]
        : []
    }),
  )
  if (!wanted.size) return new Map()
  const { paperPicture, paperInReach, holdPaper } = await import('../../pdf/src/api')
  const faces = new Map<string, string>()
  for (const [key, { file, page, card }] of wanted) {
    const at: PaperAt = { file, note, root, card }
    if (!(await paperInReach(at, reach))) continue
    const release = holdPaper(at)
    try {
      const face = await paperPicture(at, page)
      if (face) faces.set(key, face)
    } finally {
      release()
    }
  }
  return faces
}
