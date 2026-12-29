import { type DialogAnswer, EVERYWHERE, type Into, type Reach } from '@orden/contracts'
import { hostsReadFor, shownHost } from '@orden/scan/web-address'
import { escapeAll } from '@orden/markdown/html'
import { bareOf, isHeading, isNumbered, leadOf } from '@orden/markdown/lead'
import { decoded, quietly } from '../../platform/src/api'
import {
  assetWithin,
  INLINED_POLICY,
  inlinedOnly,
  deliver,
  pdfOut,
  printSheet,
  type Sheet,
  SHEET_POLICY,
  sheetWith,
  wholeSheet,
} from '../../files-out/src/api'
import {
  type Canvas,
  type CanvasNode,
  DEFAULT_INK,
  growsWithWords,
  shownSize,
  type TextAlign,
  wordsRoom,
} from '@orden/markdown/canvas'
import { planeBox } from './edits'
import {
  type Box,
  boxOf,
  centreOf,
  edgeMiddle,
  edgePath,
  grown,
  headsOf,
  isLineShape,
  linesOf,
  shapeLine,
  shapePath,
  wholeBox,
} from './geometry'
import { inkSvg } from './svg'
import { paletteOf } from './palette'
import { inkColour, type Palette } from './paint'
import { cardHtml, fileUrl, isPicture } from './render'
import { type Faces, faceOf, pdfFaces } from './faces'
import { message } from '../../ui-kit/src/api'
import { choices } from '../../modes/src/api'
import { stemOf } from '@orden/markdown/shown'
import { inkOnPaper, isPaper, onPaper, paperPalette } from './ground'

const PADDING = 32
const CARD = 'class="card" xmlns="http://www.w3.org/1999/xhtml"'
const BARE_CARD = CARD.replace('card', 'card bare')
const EMPTY: Box = { x: 0, y: 0, width: 400, height: 300 }
const colourOf = ({ color }: { color?: string }, palette: Palette, fallback: string): string =>
  color === undefined ? fallback : inkColour(color, palette)
const at = ({ x, y, width, height }: Box): string => `x="${x}" y="${y}" width="${width}" height="${height}"`
export function styles(palette: Palette): string {
  return `
    .card { box-sizing: border-box; width: 100%; height: 100%; padding: 8px 12px;
      overflow: hidden; color: ${palette.text ?? '#111'};
      font: 13px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
    .card > :first-child { margin-top: 0 }
    .card > :last-child { margin-bottom: 0 }
    .card h1, .card h2, .card h3 { margin: 0 0 4px; font-size: 1.15em; line-height: 1.3 }
    .card p, .card ul, .card ol { margin: 0 0 6px }
    .card ul, .card ol { padding-left: 1.2em }
    .bare :is(p, ul, ol, h1, h2, h3) { margin-top: 0; margin-bottom: 0 }
    .bare :is(p, ul, ol) + p { margin-top: 1.55em }
    .card img { max-width: 100% }
    .card svg.tick { vertical-align: -2px; fill: ${palette.line ?? '#d6d9de'} }
    .card code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em }
    .card a { color: ${palette.accent ?? '#4c6ef5'}; text-decoration: none }
    .label { font: 550 13px/1 ui-sans-serif, system-ui, sans-serif }
    .words { font: 13px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif }
  `
}
function asXml(html: string): string {
  const page = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const root = page.body.firstElementChild
  if (!root) return ''
  return new XMLSerializer().serializeToString(root).replace(/^<div[^>]*>|<\/div>$/g, '')
}
function drawnLead(line: string): string {
  const lead = leadOf(line)
  if (!lead.marker) return bareOf(line)
  if (isNumbered(lead)) return line.slice(lead.quote)
  return `${line.slice(lead.quote, lead.indent)}• ${line.slice(lead.item)}`
}
function plainLines(text: string): string[] {
  return text.split('\n').map((line) =>
    drawnLead(line)
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/([*_~`])(.+?)\1/g, '$2')
      .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_all, target: string, shown?: string) =>
        (shown ?? target).trim(),
      )
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1'),
  )
}
const PER_CHARACTER = 0.52
const LINE = 17
const CARD_FONT = 13
function fitted(text: string, width: number, size = CARD_FONT): string[] {
  const most = Math.max(4, Math.floor((width - 24) / (size * PER_CHARACTER)))
  const out: string[] = []
  for (const line of plainLines(text)) {
    let rest = line
    while (rest.length > most) {
      const space = rest.lastIndexOf(' ', most)
      const cut = space > most / 2 ? space : most
      out.push(rest.slice(0, cut))
      rest = rest.slice(space > most / 2 ? cut + 1 : cut)
    }
    out.push(rest)
  }
  return out
}
interface Look {
  size?: number
  align?: TextAlign
  fit?: boolean
  whole?: boolean
  colour?: string
  halo?: string
}
const SMALLEST_FIT = 4
const WORDS_LINE = 1.55
function asOnPlane(text: string): string {
  const lines = text.split('\n')
  const parts = (line = '') => !!line.trim() && !isHeading(line)
  const shown = lines.filter(
    (line, at) =>
      line.trim() ||
      (parts(lines[at + 1]) &&
        !leadOf(lines[at + 1] ?? '').marker &&
        parts(lines.slice(0, at).findLast((one) => one.trim()))),
  )
  return shown.join('\n')
}
function plainCard(text: string, box: Box, palette: Palette, look: Look = {}): string {
  let size = look.size ?? CARD_FONT
  const edge = look.halo ? 6 : 12
  const said = look.whole ? asOnPlane(text) : text
  const wide = box.width + 24 - 2 * edge
  const rows = (at: number) => Math.floor((box.height - 12) / ((LINE / CARD_FONT) * at))
  while (look.fit && size > SMALLEST_FIT && fitted(said, wide, size).length > rows(size)) size -= 0.5
  const lines = fitted(said, wide, size).slice(0, look.whole ? undefined : rows(size))
  if (!lines.length) return ''
  const own = WORDS_LINE * size
  const step = look.whole
    ? Math.min(own, (box.height - 10 - own) / Math.max(1, lines.length - 1))
    : (LINE / CARD_FONT) * size
  const x =
    look.align === 'center' ? box.x + box.width / 2 : look.align === 'right' ? box.x + box.width - edge : box.x + edge
  const anchor = look.align === 'center' ? ' text-anchor="middle"' : look.align === 'right' ? ' text-anchor="end"' : ''
  const spans = lines
    .map((line, index) => `<tspan x="${x}" y="${box.y + 7 + size + index * step}">${escapeAll(line)}</tspan>`)
    .join('')
  const halo = look.halo ? ` paint-order="stroke" stroke="${look.halo}" stroke-width="3" stroke-linejoin="round"` : ''
  return `<text font-size="${size}"${anchor} fill="${look.colour ?? palette.text ?? '#111'}"${halo} class="words">${spans}</text>`
}
function lookOf(node: CanvasNode, palette: Palette): Look {
  if (node.type !== 'text') return {}
  return {
    size: shownSize(node),
    whole: growsWithWords(node),
    ...(node.fit ? { fit: true } : {}),
    ...(node.align ? { align: node.align } : {}),
    ...(node.bare ? { halo: palette.bg ?? '#fff' } : {}),
    ...(node.bare && node.color !== undefined ? { colour: colourOf(node, palette, palette.text ?? '#111') } : {}),
  }
}
const inside = (box: Box, card: string): string => `<foreignObject ${at(box)}>${card}</foreignObject>`
function groundless(palette: Palette): string {
  const halo = palette.bg ?? '#fff'
  return `color:${palette.text ?? '#111'};text-shadow:0 0 2px ${halo},0 0 1px ${halo};`
}
interface Way {
  path: Into
  root: string | null
  plain?: boolean
  trusted?: boolean
  faces?: Faces
}
const markup = (text: string, { path, trusted }: Way): string => asXml(cardHtml(text, path, trusted ?? false))
function cardBody(node: CanvasNode, palette: Palette, way: Way): string {
  switch (node.type) {
    case 'text': {
      const look = `${node.bare ? `${groundless(palette)}padding:4px 6px;` : ''}${node.size || node.bare ? `font-size:${shownSize(node)}px;` : ''}${node.align ? `text-align:${node.align};` : ''}`
      return `<div ${node.bare ? BARE_CARD : CARD}${look ? ` style="${look}"` : ''}>${markup(node.text, way)}</div>`
    }
    case 'link':
      return `<div ${CARD}><strong>${escapeAll(shownHost(node.url))}</strong><br/><span style="opacity:.6">${escapeAll(node.url)}</span></div>`
    case 'file':
      if (isPicture(node.file)) return ''
      return `<div ${CARD} style="opacity:.75">${escapeAll(node.file)}</div>`
    case 'group':
    case 'shape':
    case 'page':
      return ''
  }
}
function shapeWords(node: CanvasNode & { type: 'shape' }, box: Box, palette: Palette, way: Way): string {
  if (!node.text) return ''
  if (way.plain) return plainCard(node.text, box, palette)
  return inside(
    box,
    `<div ${CARD} style="${groundless(palette)}display:flex;flex-direction:column;justify-content:center;text-align:center">${markup(node.text, way)}</div>`,
  )
}
export function drawnNode(node: CanvasNode, palette: Palette, way: Way): string {
  const box = boxOf(node)
  const line = colourOf(node, palette, palette.line ?? '#d6d9de')
  if (node.type === 'group') {
    const name = node.label
      ? `<text class="label" x="${box.x + 2}" y="${box.y - 6}" fill="${line}">${escapeAll(node.label)}</text>`
      : ''
    return `<g><rect ${at(box)} rx="10" fill="${line}" fill-opacity="0.07" stroke="${line}" stroke-dasharray="6 5"/>${name}</g>`
  }
  if (node.type === 'shape') {
    const stroke = colourOf(node, palette, palette.text ?? '#111')
    const open = isLineShape(node.shape)
    const look = `fill="${node.fill && !open ? stroke : 'none'}" fill-opacity="${node.fill ? 0.18 : 1}" stroke="${stroke}" stroke-width="2"`
    const words = shapeWords(node, box, palette, way)
    if (node.shape === 'rect') return `<g><rect ${at(box)} rx="4" ${look}/>${words}</g>`
    if (node.shape === 'ellipse') {
      const { x, y } = centreOf(box)
      return `<g><ellipse cx="${x}" cy="${y}" rx="${box.width / 2}" ry="${box.height / 2}" ${look}/>${words}</g>`
    }
    const d = `M ${shapePath(node)
      .map(({ x, y }) => `${x} ${y}`)
      .join(' L ')}${open ? '' : ' Z'}`
    const { from, to } = shapeLine(node)
    const head =
      node.shape === 'arrow'
        ? `<path d="M 0 0 L -11 -5.5 L -11 5.5 Z" fill="${stroke}" transform="translate(${to.x} ${to.y}) rotate(${(Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI})"/>`
        : ''
    return `<g><path d="${d}" ${look} stroke-linecap="round" stroke-linejoin="round"/>${head}${words}</g>`
  }
  if (node.type === 'file' && isPicture(node.file)) {
    return `<image ${at(box)} preserveAspectRatio="xMidYMid slice" href="${escapeAll(fileUrl(node.file, way.path, way.root))}"/>`
  }
  const face = way.faces?.get(faceOf(node))
  if (face) {
    return `<g><rect ${at(box)} rx="8" fill="${palette.surface ?? '#fff'}" stroke="${line}"/><image ${at(box)} preserveAspectRatio="xMidYMid meet" href="${escapeAll(face)}"/></g>`
  }
  const wash = node.color === undefined ? '' : ` fill-opacity="0.09"`
  const paper = node.color === undefined ? (palette.surface ?? '#fff') : line
  const card =
    node.type === 'text' && node.bare ? '' : `<rect ${at(box)} rx="8" fill="${paper}"${wash} stroke="${line}"/>`
  const room = wordsRoom(node)
  const words = way.plain
    ? plainCard(saidBy(node), room, palette, lookOf(node, palette))
    : inside(room, cardBody(node, palette, way))
  return `<g>${card}${words}</g>`
}
function saidBy(node: CanvasNode): string {
  switch (node.type) {
    case 'text':
      return node.text
    case 'link':
      return `${shownHost(node.url)}\n${node.url}`
    case 'file':
      return node.file
    case 'group':
    case 'shape':
    case 'page':
      return ''
  }
}
function drawnEdges(canvas: Canvas, palette: Palette): string {
  const out: string[] = []
  for (const { edge, ends } of linesOf(canvas.nodes, canvas.edges)) {
    const colour = colourOf(edge, palette, palette.muted ?? '#8a9099')
    const heads = headsOf(edge, ends).map(
      ({ x, y, angle }) =>
        `<path d="M 0 0 L -9 -4.5 L -9 4.5 Z" fill="${colour}" transform="translate(${x} ${y}) rotate(${angle})"/>`,
    )
    const middle = edgeMiddle(ends)
    const label =
      edge.label === undefined
        ? ''
        : `<text x="${middle.x}" y="${middle.y}" font-size="12" text-anchor="middle" dominant-baseline="middle" fill="${palette.text ?? '#111'}" paint-order="stroke" stroke="${palette.bg ?? '#fff'}" stroke-width="4" stroke-linejoin="round" class="label">${escapeAll(edge.label)}</text>`
    out.push(
      `<g><path d="${edgePath(ends)}" fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round"/>${heads.join('')}${label}</g>`,
    )
  }
  return out.join('')
}
const framed = (canvas: Canvas): Box => wholeBox(grown(planeBox(canvas) ?? EMPTY, PADDING))
export function canvasSvg(canvas: Canvas, palette: Palette, way: Way, view: Box | null = null): string {
  const box = view ? wholeBox(view) : framed(canvas)
  const { x, y, width, height } = box
  const papers = canvas.nodes.filter(isPaper)
  const paper = papers.length ? paperPalette() : palette
  const nodes = canvas.nodes.map((node) => drawnNode(node, onPaper(node, papers) ? paper : palette, way)).join('')
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"`,
    ` viewBox="${x} ${y} ${width} ${height}" width="${width}" height="${height}">`,
    `<style>${styles(palette)}</style>`,
    `<rect ${at(box)} fill="${palette.bg ?? '#fff'}"/>`,
    drawnEdges(canvas, palette),
    nodes,
    inkSvg(inkOnPaper(canvas.ink, papers, paper[DEFAULT_INK]), palette),
    `</svg>`,
  ].join('')
}
const PNG_SCALE = 2
const PNG_MOST = 8000
async function svgToPng({ width, height }: Box, whole: Blob): Promise<Blob | null> {
  const scale = Math.min(PNG_SCALE, PNG_MOST / Math.max(width, height, 1))
  const url = URL.createObjectURL(whole)
  try {
    const image = new Image()
    image.decoding = 'sync'
    await new Promise<void>((resolve, reject) => {
      image.addEventListener('load', () => resolve(), { once: true })
      image.addEventListener('error', () => reject(new Error('the drawing could not be read')), {
        once: true,
      })
      image.src = url
    })
    const paper = document.createElement('canvas')
    paper.width = Math.max(1, Math.round(width * scale))
    paper.height = Math.max(1, Math.round(height * scale))
    const ctx = paper.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(image, 0, 0, paper.width, paper.height)
    return await new Promise((resolve) => paper.toBlob(resolve, 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
}
const stem = (name: string): string => stemOf(name) || 'Canvas'
export interface Drawing {
  canvas: Canvas
  palette: Palette
  path: Into
  root: string | null
  name: string
  trusted: boolean
  reach: Reach
}
export const linkHostsRead = (nodes: readonly CanvasNode[]): Promise<void> =>
  hostsReadFor(nodes.flatMap((node) => (node.type === 'link' ? [node.url] : [])).join(' '))
async function drawnSheet(drawing: Drawing, palette: Palette, plain = false): Promise<Sheet> {
  const { canvas, path, root, trusted, reach } = drawing
  await linkHostsRead(canvas.nodes)
  const faces = new Map<string, string>()
  const blobs = new Map<string, Blob>()
  for (const [key, face] of await pdfFaces(canvas.nodes, drawing, reach)) {
    const name = `face:${String(blobs.size)}`
    faces.set(key, name)
    blobs.set(name, new Blob([(await decoded(face)).slice()], { type: 'image/png' }))
  }
  const svg = canvasSvg(canvas, palette, { path, root, plain, trusted, faces })
  return sheetWith(svg, assetWithin(drawing), 'space', blobs)
}
function chosenPalette(drawing: Drawing): Palette {
  const chosen = choices.exportAppearance
  return chosen === 'app' ? drawing.palette : paletteOf(chosen)
}
export const inlinedSvg = async (svg: string, read: { path: Into; reach: Reach }): Promise<string> =>
  (await wholeSheet(await sheetWith(svg, assetWithin(read)))).text()
export async function exportCanvasSvg(drawing: Drawing, answer: DialogAnswer | undefined) {
  const pieces = await wholeSheet(await drawnSheet(drawing, chosenPalette(drawing)), 'image/svg+xml')
  return deliver(`${stem(drawing.name)}.svg`, 'svg', 'SVG', { pieces }, answer)
}
export async function canvasPng(
  drawing: Drawing,
  palette = chosenPalette(drawing),
): Promise<{ blob: Blob; box: Box } | null> {
  const box = framed(drawing.canvas)
  const whole = await wholeSheet(await drawnSheet(drawing, palette, true), 'image/svg+xml')
  const blob = await svgToPng(box, whole).catch(quietly)
  return blob ? { blob, box } : null
}
export async function exportCanvasPng(drawing: Drawing, answer: DialogAnswer | undefined) {
  const blob = (await canvasPng(drawing))?.blob
  if (!blob) {
    message(new Error('that drawing could not be turned into a picture'), 'Nothing here')
    return
  }
  return deliver(`${stem(drawing.name)}.png`, 'png', 'PNG', { pieces: blob }, answer)
}
async function pageSheet(drawing: Drawing, palette: Palette): Promise<Required<Sheet>> {
  const drawn = await drawnSheet(drawing, palette)
  const reader = drawing.reach === EVERYWHERE
  const svg = reader ? drawn.html : inlinedOnly(drawn.html)
  const policy = reader ? SHEET_POLICY : INLINED_POLICY
  const { width, height } = framed(drawing.canvas)
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>${escapeAll(stem(drawing.name))}</title><style>@page{size:${width}px ${height}px;margin:0}html,body{margin:0;padding:0}svg{display:block}</style></head><body>${svg}</body></html>`
  return { ...drawn, html, page: { width: width / 96, height: height / 96, margin: 0, landscape: false } }
}
export const printCanvas = async (drawing: Drawing) => printSheet(await pageSheet(drawing, paletteOf('light')))
export const exportCanvasPdf = (drawing: Drawing, answer: DialogAnswer | undefined) =>
  pdfOut(drawing.name, answer, () => pageSheet(drawing, chosenPalette(drawing)))
