import { renderMarkdown } from '@orden/markdown'
import {
  type Canvas,
  type CanvasEdge,
  type CanvasNode,
  DEFAULT_INK,
  type InkStroke,
  PRESET_COLOURS,
  readCanvas,
  shownSize,
  type Side,
  wordsRoom,
} from '@orden/markdown/canvas'
import { isImageTarget } from '@orden/markdown/links'
import { heightSeen } from '@orden/markdown/words-laid'
import { type Camera, escape, type Note } from '../../sync-server/src/api'
import { type Around, type Drawn, linkTo, pictureAt, resolvers, stemOf } from './around'
import { titled } from './markdown'

interface Point {
  x: number
  y: number
}
interface Box extends Point {
  width: number
  height: number
}
const ROOM = 32
const FADED: Record<string, number> = { highlighter: 0.32, pencil: 0.9, marker: 0.95, brush: 0.95 }
const RULED = 32
function colour(value: string | undefined, fallback: string): string {
  if (value === undefined || value === DEFAULT_INK) return fallback
  if (PRESET_COLOURS.some((one) => one === value)) return `var(--canvas-${value})`
  return escape(value)
}
function bounds(canvas: Canvas): Box | null {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  const take = (x: number, y: number, reach = 0) => {
    left = Math.min(left, x - reach)
    top = Math.min(top, y - reach)
    right = Math.max(right, x + reach)
    bottom = Math.max(bottom, y + reach)
  }
  for (const node of canvas.nodes) {
    take(node.x, node.y)
    take(node.x + node.width, node.y + heightSeen(node))
  }
  for (const stroke of canvas.ink) for (const point of stroke.points) take(point.x, point.y, stroke.size)
  return Number.isFinite(left) ? { x: left, y: top, width: right - left, height: bottom - top } : null
}
function sidePoint(box: Box, side: Side): Point {
  if (side === 'top') return { x: box.x + box.width / 2, y: box.y }
  if (side === 'bottom') return { x: box.x + box.width / 2, y: box.y + box.height }
  if (side === 'left') return { x: box.x, y: box.y + box.height / 2 }
  return { x: box.x + box.width, y: box.y + box.height / 2 }
}
function facing(from: Box, to: Box): Side {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2)
  const dy = to.y + to.height / 2 - (from.y + from.height / 2)
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left'
  return dy >= 0 ? 'bottom' : 'top'
}
const NORMAL: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}
function head(at: Point, from: Point, fill: string, size: number): string {
  const angle = (Math.atan2(at.y - from.y, at.x - from.x) * 180) / Math.PI
  return `<path d="M 0 0 L -${size} -${size / 2} L -${size} ${size / 2} Z" style="fill:${fill}" transform="translate(${at.x} ${at.y}) rotate(${angle})"/>`
}
function edgeSvg(edge: CanvasEdge, from: Box, to: Box): string {
  const fromSide = edge.fromSide ?? facing(from, to)
  const toSide = edge.toSide ?? facing(to, from)
  const a = sidePoint(from, fromSide)
  const b = sidePoint(to, toSide)
  const reach = Math.max(40, Math.hypot(b.x - a.x, b.y - a.y) / 3)
  const c1 = { x: a.x + NORMAL[fromSide].x * reach, y: a.y + NORMAL[fromSide].y * reach }
  const c2 = { x: b.x + NORMAL[toSide].x * reach, y: b.y + NORMAL[toSide].y * reach }
  const stroke = colour(edge.color, 'var(--muted)')
  const heads = [
    edge.toEnd === 'none' ? '' : head(b, c2, stroke, 9),
    edge.fromEnd === 'arrow' ? head(a, c1, stroke, 9) : '',
  ].join('')
  const middle = { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 }
  const label = edge.label
    ? `<text class="label" x="${middle.x}" y="${middle.y}" text-anchor="middle" dominant-baseline="middle" paint-order="stroke" style="fill:var(--text);stroke:var(--bg);stroke-width:4px">${escape(edge.label)}</text>`
    : ''
  return `<g><path d="M ${a.x} ${a.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}" fill="none" style="stroke:${stroke}" stroke-width="2" stroke-linecap="round"/>${heads}${label}</g>`
}
function inkSvg(stroke: InkStroke): string {
  const [first, ...rest] = stroke.points
  if (!first) return ''
  const fill = colour(stroke.color, 'var(--text-strong)')
  const opacity = stroke.opacity ?? FADED[stroke.tool] ?? 1
  if (!rest.length) {
    return `<circle cx="${first.x}" cy="${first.y}" r="${stroke.size / 2}" style="fill:${fill}" fill-opacity="${opacity}"/>`
  }
  const d = `M ${first.x} ${first.y}${rest.map((one) => ` L ${one.x} ${one.y}`).join('')}`
  return `<path d="${d}" fill="none" style="stroke:${fill}" stroke-opacity="${opacity}" stroke-width="${stroke.size}" stroke-linecap="round" stroke-linejoin="round"/>`
}
const MIDDLE = 'class="card" style="display:flex;flex-direction:column;justify-content:center;text-align:center"'
function card(box: Box, html: string, filled: string | null, dress = 'class="card"'): string {
  const back =
    filled === null
      ? ''
      : `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="8" style="${filled}"/>`
  return `<g>${back}<foreignObject x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}"><div ${dress}>${html}</div></foreignObject></g>`
}
function words(around: Around, from: string, text: string, rows = false): string {
  return renderMarkdown(text, { escapeHtml: true, rows, ...resolvers(around, from) })
}
function shapeSvg(node: CanvasNode & { type: 'shape' }, box: Box, around: Around, from: string): string {
  const stroke = colour(node.color, 'var(--text)')
  const paint = (filled: boolean) =>
    `style="stroke:${stroke};fill:${filled ? stroke : 'none'}" fill-opacity="0.18" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"`
  const look = paint(node.fill === true)
  const right = box.x + box.width
  const bottom = box.y + box.height
  const middle = box.x + box.width / 2
  const line = node.up
    ? { from: { x: box.x, y: bottom }, to: { x: right, y: box.y } }
    : { from: { x: box.x, y: box.y }, to: { x: right, y: bottom } }
  let drawn: string
  if (node.shape === 'rect')
    drawn = `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="4" ${look}/>`
  else if (node.shape === 'ellipse') {
    drawn = `<ellipse cx="${middle}" cy="${box.y + box.height / 2}" rx="${box.width / 2}" ry="${box.height / 2}" ${look}/>`
  } else if (node.shape === 'rhombus') {
    const half = box.y + box.height / 2
    drawn = `<path d="M ${middle} ${box.y} L ${right} ${half} L ${middle} ${bottom} L ${box.x} ${half} Z" ${look}/>`
  } else if (node.shape === 'triangle') {
    drawn = `<path d="M ${middle} ${box.y} L ${right} ${bottom} L ${box.x} ${bottom} Z" ${look}/>`
  } else {
    const bend = node.shape === 'elbow' ? ` L ${line.to.x} ${line.from.y}` : ''
    drawn = `<path d="M ${line.from.x} ${line.from.y}${bend} L ${line.to.x} ${line.to.y}" ${paint(false)}/>`
    if (node.shape === 'arrow') drawn += head(line.to, line.from, stroke, 11)
  }
  return node.text ? drawn + card(box, words(around, from, node.text), null, MIDDLE) : drawn
}
function paperSvg(node: CanvasNode & { type: 'page' }, box: Box): string {
  const sheet = `<rect class="paper" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}"/>`
  if (node.pattern === 'blank') return sheet
  const marks: string[] = []
  if (node.pattern === 'dots') {
    for (let y = box.y + RULED; y < box.y + box.height; y += RULED) {
      for (let x = box.x + RULED; x < box.x + box.width; x += RULED) marks.push(`M ${x} ${y} h 0.01`)
    }
    return `${sheet}<path class="rule" d="${marks.join(' ')}" stroke-width="2.5" stroke-linecap="round"/>`
  }
  for (let y = box.y + RULED; y < box.y + box.height; y += RULED) marks.push(`M ${box.x} ${y} H ${box.x + box.width}`)
  if (node.pattern === 'grid') {
    for (let x = box.x + RULED; x < box.x + box.width; x += RULED) marks.push(`M ${x} ${box.y} V ${box.y + box.height}`)
  }
  return `${sheet}<path class="rule" d="${marks.join(' ')}" stroke-width="1" fill="none"/>`
}
function nodeSvg(node: CanvasNode, around: Around, from: string): string {
  const box: Box = { x: node.x, y: node.y, width: node.width, height: node.height }
  const line = colour(node.color, 'var(--line)')
  const filled =
    node.color === undefined
      ? 'fill:var(--surface);stroke:var(--line)'
      : `fill:${line};fill-opacity:0.09;stroke:${line}`
  switch (node.type) {
    case 'group': {
      const name = node.label
        ? `<text class="label" x="${box.x + 2}" y="${box.y - 6}" style="fill:${line}">${escape(node.label)}</text>`
        : ''
      return `<g><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="10" style="fill:${line};stroke:${line}" fill-opacity="0.07" stroke-dasharray="6 5"/>${name}</g>`
    }
    case 'shape':
      return shapeSvg(node, box, around, from)
    case 'page':
      return paperSvg(node, box)
    case 'text': {
      const look = [
        node.size || node.bare ? `font-size:${shownSize(node)}px` : '',
        node.align ? `text-align:${node.align};margin-inline:auto ${node.align === 'right' ? 0 : 'auto'}` : '',
        node.bare ? `color:${colour(node.color, 'var(--text)')}` : '',
      ]
      const dress = `class="card${node.bare ? ' bare' : ''}" style="${look.filter(Boolean).join(';')}"`
      return card(wordsRoom(node), words(around, from, node.text, node.bare), node.bare ? null : filled, dress)
    }
    case 'link': {
      const href = /^https?:\/\//i.test(node.url) ? escape(node.url) : ''
      const shown = escape(node.url)
      return card(box, href ? `<a href="${href}">${shown}</a>` : shown, filled)
    }
    case 'file': {
      const picture = isImageTarget(node.file) ? pictureAt(around, node.file, '', true) : undefined
      if (picture) {
        return `<image x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" preserveAspectRatio="xMidYMid slice" href="${escape(picture)}"/>`
      }
      const href = linkTo(around, node.file)
      const name = escape(stemOf(node.file))
      return card(box, href ? `<a href="${escape(href)}">${name}</a>` : name, filled)
    }
  }
}
function framed(canvas: Canvas, camera: Camera | null): { view: string; width: number; height: number } {
  if (camera) {
    const across = camera.width / camera.scale
    const down = camera.height / camera.scale
    const view = [camera.x - across / 2, camera.y - down / 2, across, down].map((one) => Number(one.toFixed(2)))
    return { view: view.join(' '), width: camera.width, height: camera.height }
  }
  const box = bounds(canvas) ?? { x: 0, y: 0, width: 400, height: 300 }
  const width = Math.max(1, Math.round(box.width + 2 * ROOM))
  const height = Math.max(1, Math.round(box.height + 2 * ROOM))
  return { view: `${Math.round(box.x - ROOM)} ${Math.round(box.y - ROOM)} ${width} ${height}`, width, height }
}
function planeSvg(canvas: Canvas, around: Around, from: string, title: string, camera: Camera | null): string {
  const { view, width, height } = framed(canvas, camera)
  const byId = new Map(canvas.nodes.map((node) => [node.id, node]))
  const edges = canvas.edges.flatMap((edge) => {
    const one = byId.get(edge.fromNode)
    const other = byId.get(edge.toNode)
    return one && other ? [edgeSvg(edge, one, other)] : []
  })
  return [
    `<svg class="plane" xmlns="http://www.w3.org/2000/svg" viewBox="${view}" width="${width}" height="${height}" role="img" aria-label="${escape(title)}">`,
    canvas.nodes
      .filter((node) => node.type === 'group' || node.type === 'page')
      .map((node) => nodeSvg(node, around, from))
      .join(''),
    edges.join(''),
    canvas.nodes
      .filter((node) => node.type !== 'group' && node.type !== 'page')
      .map((node) => nodeSvg(node, around, from))
      .join(''),
    canvas.ink.map(inkSvg).join(''),
    '</svg>',
  ].join('')
}
export function planeNote(around: Around, note: Note, text: string, camera: Camera | null = null): Drawn {
  const title = stemOf(note.path)
  return {
    title,
    body: titled(planeSvg(readCanvas(text), around, note.path, title, camera), title, around.author),
    wide: true,
  }
}
