import type { CanvasNode } from '@orden/markdown/canvas'
import type { Palette } from './paint'
import { paletteOf } from './palette'
import { fileShown } from './render'

export const isPaper = (node: CanvasNode): boolean =>
  (node.type === 'page' && !!node.file) || (node.type === 'file' && fileShown(node.file) === 'pdf')
export const isGroundless = (node: CanvasNode): boolean =>
  (node.type === 'text' && !!node.bare) || node.type === 'shape'
export function onPaper(node: CanvasNode, papers: readonly CanvasNode[]): boolean {
  if (!isGroundless(node)) return false
  const x = node.x + node.width / 2
  const y = node.y + node.height / 2
  return papers.some(
    (one) => one.id !== node.id && x >= one.x && x <= one.x + one.width && y >= one.y && y <= one.y + one.height,
  )
}
export const paperPalette = (): Palette => ({ ...paletteOf('light'), surface: '#ffffff', bg: '#ffffff' })
