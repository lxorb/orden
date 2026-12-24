import { EVERYWHERE, type PlaneShown, type Reach } from '@orden/contracts'
import { type InkStroke, readCanvas } from '@orden/markdown/canvas'
import { settled } from '@orden/markdown/pages'
import { lookedAt, seenIn } from './look'
import { pdfFaces } from './faces'
import { readPalette } from './palette'
import { strokeBox } from './ink'
import { inkPathOf } from './svg'
import { waited } from '../../platform/src/api'
import { canvasSvg, type Drawing, linkHostsRead } from './picture'

export function drawingOf(
  open: {
    text: string
    name: string
    path: string | null
    root: string | null
    trusted?: boolean
  },
  reach: Reach,
): Drawing {
  return {
    reach,
    canvas: readCanvas(open.text),
    palette: readPalette(document.documentElement),
    path: open.path,
    root: open.root,
    name: open.name,
    trusted: open.trusted ?? false,
  }
}
const AT_A_TIME = 6
async function unhurried(strokes: readonly InkStroke[], work: (stroke: InkStroke) => unknown) {
  let began = performance.now()
  for (const stroke of strokes) {
    work(stroke)
    if (performance.now() - began < AT_A_TIME) continue
    await waited()
    began = performance.now()
  }
}
export async function planeSvg(plane: PlaneShown): Promise<string | null> {
  const drawing = drawingOf(plane, EVERYWHERE)
  if (!drawing.canvas.nodes.length && !drawing.canvas.ink.length) return null
  const look = plane.look
  const whole = look?.kind === 'top' ? settled(drawing.canvas) : drawing.canvas
  await unhurried(whole.ink, strokeBox)
  const view = look ? lookedAt(whole, look) : null
  if (look && !view) return null
  const canvas = view ? seenIn(whole, view) : whole
  await unhurried(canvas.ink, inkPathOf)
  await linkHostsRead(canvas.nodes)
  const faces = await pdfFaces(canvas.nodes, { note: plane.note, root: drawing.root }, drawing.reach)
  const holder = document.createElement('div')
  const { palette, path, root } = drawing
  holder.innerHTML = canvasSvg(canvas, palette, { path, root, plain: true, faces }, view)
  const picture = holder.firstElementChild
  if (!(picture instanceof SVGSVGElement)) return null
  picture.removeAttribute('width')
  picture.removeAttribute('height')
  return picture.outerHTML
}
