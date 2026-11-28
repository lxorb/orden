import type { PlaneLook } from '@orden/contracts'
import { type Canvas, isPage } from '@orden/markdown/canvas'
import { planeBox } from './edits'
import { type Box, boxOf, overlaps } from './geometry'
import { strokeBox } from './ink'

const ROOM = 32
export function lookedAt(canvas: Canvas, look: PlaneLook): Box | null {
  const { width, height } = look
  if (width <= 0 || height <= 0) return null
  if (look.kind === 'top') {
    const first = canvas.nodes
      .filter(isPage)
      .reduce<Box | null>((top, page) => (top && top.y <= page.y ? top : boxOf(page)), null)
    if (first) {
      const wide = Math.min(first.width, width)
      return { x: first.x, y: first.y, width: wide, height: (wide * height) / width }
    }
  }
  const camera = look.kind === 'camera' ? look.camera : null
  const whole = planeBox(canvas)
  if (!camera && !whole) return null
  const scale =
    camera?.scale ?? Math.min(1, width / ((whole?.width ?? 0) + 2 * ROOM), height / ((whole?.height ?? 0) + 2 * ROOM))
  const x = camera?.x ?? (whole ? whole.x + whole.width / 2 : 0)
  const y = camera?.y ?? (whole ? whole.y + whole.height / 2 : 0)
  if (!(scale > 0)) return null
  return { x: x - width / 2 / scale, y: y - height / 2 / scale, width: width / scale, height: height / scale }
}
export function seenIn(canvas: Canvas, box: Box): Canvas {
  const near = { x: box.x - box.width, y: box.y - box.height, width: box.width * 3, height: box.height * 3 }
  const nodes = canvas.nodes.filter((node) => overlaps(boxOf(node), near))
  const ink = canvas.ink.filter((stroke) => overlaps(strokeBox(stroke), box))
  return nodes.length === canvas.nodes.length && ink.length === canvas.ink.length ? canvas : { ...canvas, nodes, ink }
}
