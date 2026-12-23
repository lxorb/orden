import { type CanvasNode, DEFAULT_INK, type InkStroke } from '@orden/markdown/canvas'
import { around, type Box, centreOf, within } from './geometry'
import { strokeBox } from './ink'
import type { Palette } from './paint'
import { paletteOf } from './palette'
import { fileShown } from './render'

export const isPaper = (node: CanvasNode): boolean =>
  (node.type === 'page' && !!node.file) || (node.type === 'file' && fileShown(node.file) === 'pdf')
const isGroundless = (node: CanvasNode): boolean => (node.type === 'text' && !!node.bare) || node.type === 'shape'
function over(papers: readonly CanvasNode[], box: Box): boolean {
  const middle = centreOf(box)
  return papers.some((paper) => within(paper, middle))
}
export const onPaper = (node: CanvasNode, papers: readonly CanvasNode[]): boolean =>
  isGroundless(node) && over(papers, node)
export const paperPalette = (): Palette => ({ ...paletteOf('light'), surface: '#ffffff', bg: '#ffffff' })
export const strokeOnPaper = (stroke: InkStroke, papers: readonly CanvasNode[]): boolean =>
  papers.length > 0 && over(papers, strokeBox(stroke))
const inked = new WeakMap<InkStroke, InkStroke>()
function paperInked(stroke: InkStroke, ink: string): InkStroke {
  const held = inked.get(stroke)
  if (held?.color === ink) return held
  const made = { ...stroke, color: ink }
  inked.set(stroke, made)
  return made
}
export function inkOnPaper(
  strokes: readonly InkStroke[],
  papers: readonly CanvasNode[],
  ink: string | undefined,
): readonly InkStroke[] {
  if (!papers.length || ink === undefined) return strokes
  const out = strokes.map((stroke) =>
    stroke.color === DEFAULT_INK && strokeOnPaper(stroke, papers) ? paperInked(stroke, ink) : stroke,
  )
  return out.some((stroke, at) => stroke !== strokes[at]) ? out : strokes
}
export function liveOnPaper(stroke: InkStroke, papers: readonly CanvasNode[], ink: string | undefined): InkStroke {
  if (!papers.length || ink === undefined || stroke.color !== DEFAULT_INK) return stroke
  const box = around(stroke.points)
  return box && over(papers, box) ? { ...stroke, color: ink } : stroke
}
export const paperInk = (papers: readonly CanvasNode[]): string | undefined =>
  papers.length ? paperPalette()[DEFAULT_INK] : undefined
