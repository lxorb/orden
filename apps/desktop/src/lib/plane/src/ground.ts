import { type CanvasNode, DEFAULT_INK, type InkStroke } from '@orden/markdown/canvas'
import { strokeBox } from './ink'
import type { Palette } from './paint'
import { paletteOf } from './palette'
import { fileShown } from './render'

export const isPaper = (node: CanvasNode): boolean =>
  (node.type === 'page' && !!node.file) || (node.type === 'file' && fileShown(node.file) === 'pdf')
const isGroundless = (node: CanvasNode): boolean => (node.type === 'text' && !!node.bare) || node.type === 'shape'
export function onPaper(node: CanvasNode, papers: readonly CanvasNode[]): boolean {
  if (!isGroundless(node)) return false
  const x = node.x + node.width / 2
  const y = node.y + node.height / 2
  return papers.some(
    (one) => one.id !== node.id && x >= one.x && x <= one.x + one.width && y >= one.y && y <= one.y + one.height,
  )
}
export const paperPalette = (): Palette => ({ ...paletteOf('light'), surface: '#ffffff', bg: '#ffffff' })
function within(x: number, y: number, papers: readonly CanvasNode[]): boolean {
  return papers.some((one) => x >= one.x && x <= one.x + one.width && y >= one.y && y <= one.y + one.height)
}
export function strokeOnPaper(stroke: InkStroke, papers: readonly CanvasNode[]): boolean {
  if (!papers.length) return false
  const box = strokeBox(stroke)
  return within(box.x + box.width / 2, box.y + box.height / 2, papers)
}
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
  const [first] = stroke.points
  if (!papers.length || ink === undefined || !first || stroke.color !== DEFAULT_INK) return stroke
  let { x: left, x: right, y: top, y: bottom } = first
  for (const { x, y } of stroke.points) {
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    if (y > bottom) bottom = y
  }
  return within((left + right) / 2, (top + bottom) / 2, papers) ? { ...stroke, color: ink } : stroke
}
export const paperInk = (papers: readonly CanvasNode[]): string | undefined =>
  papers.length ? paperPalette()[DEFAULT_INK] : undefined
