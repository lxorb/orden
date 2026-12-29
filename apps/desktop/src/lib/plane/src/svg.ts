import { escapeAll } from '@orden/markdown/html'
import type { InkStroke } from '@orden/markdown/canvas'
import { inkOpacity, inkPath } from './ink'
import { outlineOf } from './outline'
import { INK_STYLES } from './styles'
import { inkColour, type Palette } from './paint'

interface Written {
  size: number
  tool: InkStroke['tool']
  d: string
}
const written = new WeakMap<InkStroke['points'], Written>()
export function inkPathOf(stroke: InkStroke): string {
  const held = written.get(stroke.points)
  if (held?.size === stroke.size && held.tool === stroke.tool) return held.d
  const d = inkPath(outlineOf(stroke), stroke.unit)
  written.set(stroke.points, { size: stroke.size, tool: stroke.tool, d })
  return d
}
export function inkSvg(strokes: readonly InkStroke[], palette: Palette): string {
  const out: string[] = []
  for (const stroke of strokes) {
    const d = inkPathOf(stroke)
    if (!d) continue
    const colour = escapeAll(inkColour(stroke.color, palette))
    const blend = INK_STYLES[stroke.tool].multiply ? ' style="mix-blend-mode:multiply"' : ''
    out.push(`<path d="${d}" fill="${colour}" fill-opacity="${inkOpacity(stroke)}"${blend}/>`)
  }
  return out.join('')
}
