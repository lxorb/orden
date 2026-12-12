import type { Reach } from '@orden/contracts'
import type { CanvasNode } from '@orden/markdown/canvas'
import { fileShown, pageOfFile } from './render'

export type Faces = ReadonlyMap<string, string>
export const NO_FACES: Faces = new Map()
function paperOf(node: CanvasNode): { file: string; page: number } | null {
  if (node.type === 'file') return { file: node.file, page: pageOfFile(node) }
  if (node.type === 'page' && node.file) return { file: node.file, page: node.page ?? 1 }
  return null
}
export function faceOf(node: CanvasNode): string {
  const paper = paperOf(node)
  return paper ? `${String(paper.page)}\n${paper.file}` : ''
}
export async function pdfFaces(
  nodes: readonly CanvasNode[],
  at: { note: string | null; root: string | null; shared?: string | null },
  reach: Reach,
): Promise<Faces> {
  const wanted = new Map(
    nodes.flatMap((node) => {
      const paper = paperOf(node)
      return paper && fileShown(paper.file) === 'pdf' ? [[faceOf(node), paper] as const] : []
    }),
  )
  if (!wanted.size) return NO_FACES
  const { paperPicture, paperInReach, holdPaper } = await import('../../pdf/src/api')
  const faces = new Map<string, string>()
  for (const [key, { file, page }] of wanted) {
    if (!(await paperInReach({ ...at, file }, reach))) continue
    const release = holdPaper({ ...at, file })
    try {
      const face = await paperPicture({ ...at, file }, page).catch(() => null)
      if (face) faces.set(key, face)
    } finally {
      release()
    }
  }
  return faces
}
