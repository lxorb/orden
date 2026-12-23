import { type DialogAnswer, EVERYWHERE, type Reach } from '@orden/contracts'
import { hostsReadFor, shownHost } from '@orden/scan/web-address'
import { escapeAll } from '@orden/markdown/html'
import { decoded, invoke, isDesktop } from '../../platform/src/api'
import {
  assetsOf,
  assetWithin,
  INLINED_POLICY,
  inlinedOnly,
  chooseTarget,
  deliver,
  inlineImages,
  localSources,
  printsInFrame,
  printWithPictures,
  SHEET_POLICY,
  wholeSheet,
  writtenPdf,
  printingInstead,
} from '../../files-out/src/api'
import { type Canvas, type CanvasNode, DEFAULT_INK, type TextAlign } from '@orden/markdown/canvas'
import { planeBox, shownSize } from './edits'
import { arrowAt, type Box, boxOf, edgeEnds, edgeMiddle, edgePath, isLineShape, shapeLine, shapePath } from './geometry'
import { inkSvg } from './svg'
import { paletteOf } from './palette'
import type { Palette } from './paint'
import { cardHtml, fileUrl, isPicture } from './render'
import { type Faces, faceOf, NO_FACES, pdfFaces } from './faces'
import { message } from '../../ui-kit/src/api'
import { choices } from '../../modes/src/api'
import { stemOf } from '@orden/markdown/shown'
import { inkOnPaper, isPaper, onPaper, paperPalette } from './ground'

const PADDING = 32
function colourOf(node: { color?: string }, palette: Palette, fallback: string): string {
  const colour = node.color
  if (colour === undefined) return fallback
  return palette[colour] ?? colour
}
export function styles(palette: Palette): string {
  return `
    .card { box-sizing: border-box; width: 100%; height: 100%; padding: 8px 12px;
      overflow: hidden; color: ${palette.text ?? '#111'};
      font: 13px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
    .card > :first-child { margin-top: 0 }
    .card > :last-child { margin-bottom: 0 }
    .card h1, .card h2, .card h3 { margin: 0 0 4px; font-size: 1.15em; line-height: 1.3 }
    .card p { margin: 0 0 6px }
    .card ul, .card ol { margin: 0 0 6px; padding-left: 1.2em }
    .card img { max-width: 100% }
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
function plainLines(text: string): string[] {
  return text.split('\n').map((line) =>
    line
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s{0,3}[-*+]\s+/, '• ')
      .replace(/^\s{0,3}>\s?/, '')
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
  colour?: string
  halo?: string
}
const SMALLEST_FIT = 4
function plainCard(text: string, box: Box, palette: Palette, look: Look = {}): string {
  let size = look.size ?? CARD_FONT
  const step = (at: number) => (LINE / CARD_FONT) * at
  const rows = (at: number) => Math.floor((box.height - 12) / step(at))
  while (look.fit && size > SMALLEST_FIT && fitted(text, box.width, size).length > rows(size)) size -= 0.5
  const lines = fitted(text, box.width, size).slice(0, rows(size))
  if (!lines.length) return ''
  const x =
    look.align === 'center' ? box.x + box.width / 2 : look.align === 'right' ? box.x + box.width - 12 : box.x + 12
  const anchor = look.align === 'center' ? ' text-anchor="middle"' : look.align === 'right' ? ' text-anchor="end"' : ''
  const spans = lines
    .map((line, index) => `<tspan x="${x}" y="${box.y + 7 + size + index * step(size)}">${escapeAll(line)}</tspan>`)
    .join('')
  const halo = look.halo ? ` paint-order="stroke" stroke="${look.halo}" stroke-width="3" stroke-linejoin="round"` : ''
  return `<text font-size="${size}"${anchor} fill="${look.colour ?? palette.text ?? '#111'}"${halo} class="words">${spans}</text>`
}
function lookOf(node: CanvasNode, palette: Palette): Look {
  if (node.type !== 'text') return {}
  return {
    size: shownSize(node),
    ...(node.fit ? { fit: true } : {}),
    ...(node.align ? { align: node.align } : {}),
    ...(node.bare ? { halo: palette.bg ?? '#fff' } : {}),
    ...(node.bare && node.color !== undefined ? { colour: colourOf(node, palette, palette.text ?? '#111') } : {}),
  }
}
function groundless(palette: Palette): string {
  const halo = palette.bg ?? '#fff'
  return `color:${palette.text ?? '#111'};text-shadow:0 0 2px ${halo},0 0 1px ${halo};`
}
function cardBody(node: CanvasNode, canvasPath: string | null, trusted: boolean, palette: Palette): string {
  switch (node.type) {
    case 'text': {
      const look = `${node.bare ? groundless(palette) : ''}${node.size || node.bare ? `font-size:${shownSize(node)}px;` : ''}${node.align ? `text-align:${node.align};` : ''}`
      return `<div class="card" xmlns="http://www.w3.org/1999/xhtml"${look ? ` style="${look}"` : ''}>${asXml(cardHtml(node.text, canvasPath, trusted))}</div>`
    }
    case 'link':
      return `<div class="card" xmlns="http://www.w3.org/1999/xhtml"><strong>${escapeAll(shownHost(node.url))}</strong><br/><span style="opacity:.6">${escapeAll(node.url)}</span></div>`
    case 'file':
      if (isPicture(node.file)) return ''
      return `<div class="card" xmlns="http://www.w3.org/1999/xhtml" style="opacity:.75">${escapeAll(node.file)}</div>`
    case 'group':
    case 'shape':
    case 'page':
      return ''
  }
}
function shapeWords(
  node: CanvasNode & { type: 'shape' },
  box: Box,
  palette: Palette,
  canvasPath: string | null,
  plain: boolean,
  trusted: boolean,
): string {
  if (!node.text) return ''
  if (plain) return plainCard(node.text, box, palette)
  return `<foreignObject x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}"><div class="card" xmlns="http://www.w3.org/1999/xhtml" style="${groundless(palette)}display:flex;flex-direction:column;justify-content:center;text-align:center">${asXml(cardHtml(node.text, canvasPath, trusted))}</div></foreignObject>`
}
export function drawnNode(
  node: CanvasNode,
  palette: Palette,
  canvasPath: string | null,
  root: string | null,
  plain: boolean,
  trusted: boolean,
  faces: Faces = NO_FACES,
): string {
  const box = boxOf(node)
  const line = colourOf(node, palette, palette.line ?? '#d6d9de')
  if (node.type === 'group') {
    const name = node.label
      ? `<text class="label" x="${box.x + 2}" y="${box.y - 6}" fill="${line}">${escapeAll(node.label)}</text>`
      : ''
    return `<g><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="10" fill="${line}" fill-opacity="0.07" stroke="${line}" stroke-dasharray="6 5"/>${name}</g>`
  }
  if (node.type === 'shape') {
    const stroke = colourOf(node, palette, palette.text ?? '#111')
    const fill = node.fill ? stroke : 'none'
    const opacity = node.fill ? 0.18 : 1
    const words = shapeWords(node, box, palette, canvasPath, plain, trusted)
    if (node.shape === 'rect') {
      return `<g><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="4" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="2"/>${words}</g>`
    }
    if (node.shape === 'ellipse') {
      return `<g><ellipse cx="${box.x + box.width / 2}" cy="${box.y + box.height / 2}" rx="${box.width / 2}" ry="${box.height / 2}" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="2"/>${words}</g>`
    }
    const corners = shapePath(node)
    const open = isLineShape(node.shape)
    const d = `M ${corners.map((one) => `${one.x} ${one.y}`).join(' L ')}${open ? '' : ' Z'}`
    const ends = shapeLine(node)
    const head =
      node.shape === 'arrow'
        ? `<path d="M 0 0 L -11 -5.5 L -11 5.5 Z" fill="${stroke}" transform="translate(${ends.to.x} ${ends.to.y}) rotate(${(Math.atan2(ends.to.y - ends.from.y, ends.to.x - ends.from.x) * 180) / Math.PI})"/>`
        : ''
    const body = `<path d="${d}" fill="${open ? 'none' : fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    return `<g>${body}${head}${shapeWords(node, box, palette, canvasPath, plain, trusted)}</g>`
  }
  if (node.type === 'file' && isPicture(node.file)) {
    return `<image x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" preserveAspectRatio="xMidYMid slice" href="${escapeAll(fileUrl(node.file, root))}"/>`
  }
  const face = faces.get(faceOf(node))
  if (face) {
    return `<g><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="8" fill="${palette.surface ?? '#fff'}" stroke="${line}"/><image x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" preserveAspectRatio="xMidYMid meet" href="${escapeAll(face)}"/></g>`
  }
  const wash = node.color === undefined ? '' : ` fill-opacity="0.09"`
  const paper = node.color === undefined ? (palette.surface ?? '#fff') : line
  const card =
    node.type === 'text' && node.bare
      ? ''
      : `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="8" fill="${paper}"${wash} stroke="${line}"/>`
  if (plain) {
    return `<g>${card}${plainCard(saidBy(node), box, palette, lookOf(node, palette))}</g>`
  }
  return `<g>${card}<foreignObject x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}">${cardBody(node, canvasPath, trusted, palette)}</foreignObject></g>`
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
  const byId = new Map(canvas.nodes.map((node) => [node.id, node]))
  const out: string[] = []
  for (const edge of canvas.edges) {
    const from = byId.get(edge.fromNode)
    const to = byId.get(edge.toNode)
    if (!from || !to) continue
    const colour = colourOf(edge, palette, palette.muted ?? '#8a9099')
    const ends = edgeEnds(edge, boxOf(from), boxOf(to))
    const heads: string[] = []
    for (const head of [
      edge.fromEnd === 'arrow' ? arrowAt(ends.from, ends.fromSide) : null,
      edge.toEnd === 'none' ? null : arrowAt(ends.to, ends.toSide),
    ]) {
      if (head) {
        heads.push(
          `<path d="M 0 0 L -9 -4.5 L -9 4.5 Z" fill="${colour}" transform="translate(${head.x} ${head.y}) rotate(${head.angle})"/>`,
        )
      }
    }
    const middle = edge.label === undefined ? '' : edgeMiddle(ends)
    const label =
      typeof middle === 'string' || edge.label === undefined
        ? ''
        : `<text x="${middle.x}" y="${middle.y}" font-size="12" text-anchor="middle" dominant-baseline="middle" fill="${palette.text ?? '#111'}" paint-order="stroke" stroke="${palette.bg ?? '#fff'}" stroke-width="4" stroke-linejoin="round" class="label">${escapeAll(edge.label)}</text>`
    out.push(
      `<g><path d="${edgePath(ends)}" fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round"/>${heads.join('')}${label}</g>`,
    )
  }
  return out.join('')
}
export function canvasSvg(
  canvas: Canvas,
  palette: Palette,
  canvasPath: string | null,
  root: string | null,
  plain = false,
  trusted = false,
  faces: Faces = NO_FACES,
  view: Box | null = null,
): string {
  const box = planeBox(canvas) ?? {
    x: 0,
    y: 0,
    width: 400,
    height: 300,
  }
  const room = view ? 0 : PADDING
  const shown = view ?? box
  const x = Math.round(shown.x - room)
  const y = Math.round(shown.y - room)
  const width = Math.max(1, Math.round(shown.width + 2 * room))
  const height = Math.max(1, Math.round(shown.height + 2 * room))
  const papers = canvas.nodes.filter(isPaper)
  const paper = papers.length ? paperPalette() : palette
  const nodes = canvas.nodes
    .map((node) => drawnNode(node, onPaper(node, papers) ? paper : palette, canvasPath, root, plain, trusted, faces))
    .join('')
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"`,
    ` viewBox="${x} ${y} ${width} ${height}" width="${width}" height="${height}">`,
    `<style>${styles(palette)}</style>`,
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${palette.bg ?? '#fff'}"/>`,
    drawnEdges(canvas, palette),
    nodes,
    inkSvg(inkOnPaper(canvas.ink, papers, paper[DEFAULT_INK]), palette),
    `</svg>`,
  ].join('')
}
const PNG_SCALE = 2
const PNG_MOST = 8000
function viewOf(svg: string): Box {
  const size = /viewBox="(-?\d+) (-?\d+) (\d+) (\d+)"/.exec(svg)
  return {
    x: Number(size?.[1] ?? 0),
    y: Number(size?.[2] ?? 0),
    width: Number(size?.[3] ?? 800),
    height: Number(size?.[4] ?? 600),
  }
}
const sizeOf = (svg: string): { width: number; height: number } => viewOf(svg)
async function svgToPng(svg: string, whole: string | Blob): Promise<Blob | null> {
  const { width, height } = sizeOf(svg)
  const scale = Math.min(PNG_SCALE, PNG_MOST / Math.max(width, height, 1))
  const url = URL.createObjectURL(new Blob([whole], { type: 'image/svg+xml' }))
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
  path: string | null
  root: string | null
  name: string
  trusted: boolean
  reach: Reach
}
async function readySvg(
  drawing: Drawing,
  palette: Palette,
  plain = false,
): Promise<{ svg: string; whole: string | Blob }> {
  const svg = canvasSvg(
    drawing.canvas,
    palette,
    drawing.path,
    drawing.root,
    plain,
    drawing.trusted,
    await facesOf(drawing),
  )
  return { svg, whole: await wholeSheet(svg, assetWithin(drawing.reach)) }
}
export const linkHostsRead = (nodes: readonly CanvasNode[]): Promise<void> =>
  hostsReadFor(nodes.flatMap((node) => (node.type === 'link' ? [node.url] : [])).join(' '))
async function facesOf(drawing: Drawing): Promise<Faces> {
  await linkHostsRead(drawing.canvas.nodes)
  return pdfFaces(drawing.canvas.nodes, { note: drawing.path, root: drawing.root }, drawing.reach)
}
function chosenPalette(drawing: Drawing): Palette {
  const chosen = choices.exportAppearance
  return chosen === 'app' ? drawing.palette : paletteOf(chosen)
}
const DRAWN = /(<image\b[^>]*?\bhref=")([^"]*)(")/g
export async function inlinedSvg(svg: string, reach: Reach): Promise<string> {
  const fromAsset = assetWithin(reach)
  try {
    const drawn = [...svg.matchAll(DRAWN)].map((match) => `<img src="${match[2] ?? ''}">`)
    const found = await assetsOf(localSources(drawn.join('')), fromAsset)
    return await inlineImages(
      svg.replace(
        DRAWN,
        (_whole: string, before: string, src: string, after: string) => `${before}${found.get(src) ?? src}${after}`,
      ),
      fromAsset,
    )
  } catch {
    return svg
  }
}
export async function exportCanvasSvg(drawing: Drawing, answer: DialogAnswer | undefined) {
  const { whole } = await readySvg(drawing, chosenPalette(drawing))
  return deliver(
    `${stem(drawing.name)}.svg`,
    'svg',
    'SVG',
    { pieces: new Blob([whole], { type: 'image/svg+xml' }) },
    answer,
  )
}
export async function canvasPng(
  drawing: Drawing,
  palette = chosenPalette(drawing),
): Promise<{ blob: Blob; box: Box } | null> {
  const { svg, whole } = await readySvg(drawing, palette, true)
  const blob = await svgToPng(svg, whole).catch(() => null)
  return blob ? { blob, box: viewOf(svg) } : null
}
export async function exportCanvasPng(drawing: Drawing, answer: DialogAnswer | undefined) {
  const blob = (await canvasPng(drawing))?.blob
  if (!blob) {
    message(new Error('that drawing could not be turned into a picture'), 'Nothing here')
    return
  }
  return deliver(`${stem(drawing.name)}.png`, 'png', 'PNG', { pieces: blob }, answer)
}
function sheetOf(drawing: Drawing, faces: Faces, palette: Palette) {
  const drawn = canvasSvg(drawing.canvas, palette, drawing.path, drawing.root, false, drawing.trusted, faces)
  const reader = drawing.reach === EVERYWHERE
  const svg = reader ? drawn : inlinedOnly(drawn)
  const policy = reader ? SHEET_POLICY : INLINED_POLICY
  const { width, height } = sizeOf(svg)
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>${escapeAll(stem(drawing.name))}</title><style>@page{size:${width}px ${height}px;margin:0}html,body{margin:0;padding:0}svg{display:block}</style></head><body>${svg}</body></html>`
  return { html, page: { width: width / 96, height: height / 96, margin: 0, landscape: false } }
}
async function printSheet(drawing: Drawing, faces: Faces, palette: Palette) {
  if (!printsInFrame()) {
    const { html, page } = sheetOf(drawing, faces, palette)
    await printWithPictures(html, assetWithin(drawing.reach), page)
    return
  }
  const links = new Map<string, string>()
  try {
    for (const [key, face] of faces) {
      const bytes = await decoded(face)
      links.set(key, URL.createObjectURL(new Blob([bytes.slice()], { type: 'image/png' })))
    }
    const { html, page } = sheetOf(drawing, links, palette)
    await printWithPictures(html, assetWithin(drawing.reach), page)
  } finally {
    for (const link of links.values()) URL.revokeObjectURL(link)
  }
}
export async function printCanvas(drawing: Drawing) {
  await printSheet(drawing, await facesOf(drawing), paletteOf('light'))
}
export async function exportCanvasPdf(drawing: Drawing, answer: DialogAnswer | undefined) {
  const native = isDesktop && (await invoke<boolean>('pdf_supported').catch(() => false))
  const target = native ? await chooseTarget(drawing.name, 'pdf', 'PDF', answer) : null
  if (native && !target) return
  const faces = await facesOf(drawing)
  if (target) {
    const { html, page } = sheetOf(drawing, faces, chosenPalette(drawing))
    const written = await writtenPdf(await wholeSheet(html, assetWithin(drawing.reach)), target, page)
    if (written !== false) return written ? target : undefined
  }
  printingInstead(target, answer)
  await printSheet(drawing, faces, chosenPalette(drawing))
}
