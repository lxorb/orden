import type { CanvasEdge, CanvasNode } from '@orden/markdown/canvas'
import { type Box, boxOf, edgeEnds, overlaps, type Palette } from '../../plane/src/api'

export interface FarScene {
  nodes: readonly CanvasNode[]
  edges: readonly CanvasEdge[]
  picked: ReadonlySet<string>
  dimmed: boolean
  skip: string | null
  view: Box
  scale: number
  originX: number
  originY: number
  width: number
  height: number
  palette: Palette
  ratio: number
}
export function paintFar(canvas: HTMLCanvasElement, scene: FarScene): void {
  const { nodes, edges, picked, dimmed, skip, view, scale, originX, originY, palette, ratio } = scene
  const context = canvas.getContext('2d')
  if (!context) return
  const tint = (colour: string | undefined): string | null =>
    colour === undefined ? null : (palette[colour] ?? colour)
  const wide = Math.max(1, Math.round(scene.width * ratio))
  const tall = Math.max(1, Math.round(scene.height * ratio))
  if (canvas.width !== wide) canvas.width = wide
  if (canvas.height !== tall) canvas.height = tall
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, wide, tall)
  const k = scale * ratio
  context.setTransform(k, 0, 0, k, originX * ratio, originY * ratio)
  const pixel = 1 / scale
  const surface = palette.surface ?? '#ffffff'
  const line = palette.line ?? '#d6d9de'
  const accent = palette.accent ?? '#4c6ef5'
  const muted = palette.muted ?? '#8a9099'
  const byId = new Map<string, Box>()
  for (const node of nodes) byId.set(node.id, boxOf(node))
  context.lineCap = 'round'
  for (const edge of edges) {
    const from = byId.get(edge.fromNode)
    const to = byId.get(edge.toNode)
    if (!from || !to) continue
    if (!overlaps(from, view) && !overlaps(to, view)) continue
    const ends = edgeEnds(edge, from, to)
    const chosen = picked.has(edge.id)
    context.globalAlpha = dimmed && !chosen ? 0.25 : 1
    context.strokeStyle = chosen ? accent : (tint(edge.color) ?? muted)
    context.lineWidth = (chosen ? 2 : 1) * pixel
    context.beginPath()
    context.moveTo(ends.from.x, ends.from.y)
    context.lineTo(ends.to.x, ends.to.y)
    context.stroke()
  }
  for (const node of nodes) {
    if (node.id === skip) continue
    const box = byId.get(node.id)
    if (!box || !overlaps(box, view)) continue
    const chosen = picked.has(node.id)
    const colour = tint(node.color)
    const shown = dimmed && !chosen ? 0.25 : 1
    const fill = (style: string, alpha: number, { x, y, width, height }: Box) => {
      context.globalAlpha = shown * alpha
      context.fillStyle = style
      context.fillRect(x, y, width, height)
    }
    if (node.type !== 'group') fill(surface, 1, box)
    if (colour) fill(colour, node.type === 'group' ? 0.06 : 0.09, box)
    if (node.type === 'text' && node.text.trim() && box.height * scale >= 8) {
      const inset = Math.min(box.width, box.height) * 0.15
      const [x, y, width] = [box.x + inset, box.y + inset, box.width - 2 * inset]
      const height = Math.max(pixel, box.height * 0.12)
      fill(muted, 0.35, { x, y, width: width * 0.7, height })
      if (box.height * scale >= 16) fill(muted, 0.35, { x, y: y + 2 * height, width: width * 0.45, height })
    }
    context.globalAlpha = shown
    context.strokeStyle = chosen ? accent : (colour ?? line)
    context.lineWidth = (chosen ? 2 : 1) * pixel
    context.strokeRect(box.x, box.y, box.width, box.height)
  }
  context.globalAlpha = 1
}
