import type { DialogAnswer, Reach } from '@orden/contracts'
import { movedBy, pagesOf } from '@orden/markdown/pages'
import { type Canvas, type CanvasNode, type PageNode, readCanvas, rulingStep } from '@orden/markdown/canvas'
import {
  INK_STYLES,
  inkOpacity,
  outlineOf,
  inkColour,
  type Palette,
  DEFAULT_INK,
  paletteOf,
  drawnNode,
  linkHostsRead,
  inlinedSvg,
  styles,
  tickPath,
  type Faces,
  pdfFaces,
  inkSvg,
  type Box,
  isPaper,
  onPaper,
  overlaps,
  paperPalette,
} from '../../plane/src/api'
import { busy } from '../../ui-kit/src/api'
import {
  cssColour,
  loading,
  paperBytesOf,
  paperInReach,
  paperIsLocked,
  paperPicture,
  paperUnder,
  PDF_TO_CSS,
  pdfjs,
  sharpness,
  svgToPng,
} from '../../pdf/src/api'
import { deliver, printSheet, zipOf } from '../../files-out/src/api'
import { laidOut, type Laid, localFaces, type Run, type TextCard } from './laid'
import { strokesOn } from './thumbs'
import { escapeAll } from '@orden/markdown/html'
import { stemOf } from '@orden/markdown/shown'

function saidLocked(): void {
  busy.failed('This PDF is locked by its owner')
}
export interface PagesOut {
  canvas: Canvas
  palette: Palette
  path: string | null
  root: string | null
  shared?: string | null
  name: string
  trusted?: boolean
  laid?: ReadonlyMap<string, Laid>
  faces?: Faces
  scheme?: 'light' | 'dark' | 'app'
  reach: Reach
}
const allCards = (canvas: Canvas): CanvasNode[] => [
  ...new Set(pagesOf(canvas).flatMap((page) => cardsOn(canvas, page))),
]
async function facedOf(out: PagesOut): Promise<PagesOut> {
  if (out.faces) return out
  await linkHostsRead(allCards(out.canvas))
  const faces = await pdfFaces(
    allCards(out.canvas),
    { note: out.path, root: out.root, shared: out.shared ?? null },
    out.reach,
  )
  return { ...out, faces }
}
export async function laidOf(given: PagesOut): Promise<PagesOut> {
  const out = await facedOf(given)
  if (out.laid) return out
  const cards = allCards(out.canvas).filter((node): node is TextCard => node.type === 'text' && !!node.text.trim())
  const papers = out.canvas.nodes.filter(isPaper)
  const scheme = out.scheme
  const laid = await laidOut(cards, { path: out.path, root: out.root, trusted: out.trusted ?? false }, (card) =>
    scheme === undefined || onPaper(card, papers) ? 'light' : scheme,
  )
  return { ...out, laid }
}
export const pagesOutOf = (
  open: {
    text: string
    name: string
    path: string | null
    root: string | null
    shared?: string | null
    trusted?: boolean
  },
  reach: Reach,
): PagesOut => ({
  reach,
  canvas: readCanvas(open.text),
  palette: paletteOf('light'),
  path: open.path,
  root: open.root,
  shared: open.shared ?? null,
  name: open.name,
  trusted: open.trusted ?? false,
})
const stem = (name: string): string => stemOf(name) || 'Pages'
const cardsOn = (canvas: Canvas, page: PageNode): CanvasNode[] =>
  canvas.nodes.filter((node) => node.type !== 'page' && overlaps(node, page))
const whitened = (palette: Palette): Palette => ({
  [DEFAULT_INK]: '#0b0d10',
  text: '#1a1d23',
  line: '#d6d9de',
  dot: '#d5dce5',
  ...palette,
  surface: '#ffffff',
  bg: '#ffffff',
})
const SHEET = 18810
function sheetsOf(pages: readonly PageNode[]): PageNode[] {
  return pages.flatMap((page) => {
    if (page.file || page.height <= SHEET) return [page]
    return Array.from({ length: Math.ceil(page.height / SHEET) }, (_, at) => ({
      ...page,
      y: page.y + at * SHEET,
      height: Math.min(SHEET, page.height - at * SHEET),
    }))
  })
}
type Bar = readonly [left: number, top: number, width: number, height: number]
function rulingOf({ width, pattern, spacing }: PageNode): { size: Size; bars: Bar[] } | null {
  const step = rulingStep(pattern, spacing)
  const size = { width: step, height: step }
  switch (pattern) {
    case 'lines':
      return { size: { width, height: step }, bars: [[0, step - 1, width, 1]] }
    case 'grid':
      return {
        size,
        bars: [
          [0, step - 1, step, 1],
          [step - 1, 0, 1, step],
        ],
      }
    case 'dots':
      return { size, bars: [[step / 2 - 0.75, step / 2 - 0.75, 1.5, 1.5]] }
    case 'blank':
      return null
  }
}
function rulingSvg(page: PageNode, rule: string): string {
  const ruling = rulingOf(page)
  if (!ruling) return ''
  const { width, height } = ruling.size
  const bars = ruling.bars.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${rule}"/>`)
  const dot = `<circle cx="${width / 2}" cy="${height / 2}" r="1" fill="${rule}"/>`
  const body = page.pattern === 'dots' ? dot : bars.join('')
  return `<pattern id="ruling" patternUnits="userSpaceOnUse" width="${width}" height="${height}">${body}</pattern>`
}
export function pageSvg(
  out: PagesOut,
  page: PageNode,
  index: number,
  plain = false,
  paper: string | null = null,
  ground = true,
): string {
  const strokes = strokesOn(page, out.canvas.ink).map((stroke) => movedBy(stroke, -page.x, -page.y))
  const themed = out.scheme !== undefined
  const palette = themed ? out.palette : whitened(out.palette)
  const paperLook = themed ? paperPalette() : palette
  const papers = out.canvas.nodes.filter(isPaper)
  const sheet = page.file || !themed ? '#ffffff' : (palette.surface ?? '#ffffff')
  const ink = inkSvg(strokes, palette)
  const ruling = page.file ? '' : rulingSvg(page, palette.dot ?? '')
  const cards = cardsOn(out.canvas, page)
    .map((node) => {
      const look = onPaper(node, papers) ? paperLook : palette
      return plain && node.type === 'text'
        ? laidSvg(node, out.laid?.get(node.id) ?? NOT_LAID, look)
        : drawnNode(node, look, { ...out, plain })
    })
    .join('')
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${page.width}" height="${page.height}"`,
    ` viewBox="0 0 ${page.width} ${page.height}">`,
    `<title>Page ${index}</title>`,
    cards ? `<style>${plain ? localFaces() : ''}${styles(palette)}</style>` : '',
    `<defs><clipPath id="sheet"><rect width="${page.width}" height="${page.height}"/></clipPath>${ruling}</defs>`,
    ground ? `<rect width="${page.width}" height="${page.height}" fill="${sheet}"/>` : '',
    paper ? `<image href="${paper}" width="${page.width}" height="${page.height}" preserveAspectRatio="none"/>` : '',
    ruling ? `<rect width="${page.width}" height="${page.height}" fill="url(#ruling)"/>` : '',
    cards ? `<g clip-path="url(#sheet)"><g transform="translate(${-page.x} ${-page.y})">${cards}</g></g>` : '',
    ink,
    '</svg>',
  ].join('')
}
async function paperAt(out: PagesOut, page: PageNode) {
  if (!page.file || page.page === undefined) return null
  const at = { file: page.file, note: out.path, root: out.root, shared: out.shared ?? null }
  if (!(await paperInReach(at, out.reach))) return null
  if (await paperIsLocked(at)) {
    saidLocked()
    return null
  }
  return { at, number: page.page }
}
async function paperBehind(out: PagesOut, page: PageNode): Promise<string | null> {
  const paper = await paperAt(out, page)
  return paper ? paperPicture(paper.at, paper.number) : null
}
async function zipped(
  out: PagesOut,
  type: 'svg' | 'png',
  answer: DialogAnswer | undefined,
  drawn: (page: PageNode, number: number) => Promise<string | Uint8Array | null>,
) {
  const pages = sheetsOf(pagesOf(out.canvas))
  const name = stem(out.name)
  const entries: { path: string; body: string | Uint8Array }[] = []
  for (const [at, page] of pages.entries()) {
    const body = await drawn(page, at + 1)
    const number = String(at + 1).padStart(String(pages.length).length, '0')
    if (body) entries.push({ path: `${name}/${name} ${number}.${type}`, body })
  }
  if (!entries.length) return
  return deliver(`${name} pages.zip`, 'zip', 'ZIP', { bytes: await zipOf(entries), mime: 'application/zip' }, answer)
}
export async function exportPagesSvg(given: PagesOut, answer: DialogAnswer | undefined) {
  const out = await facedOf(given)
  return zipped(out, 'svg', answer, async (page, number) =>
    inlinedSvg(pageSvg(out, page, number, false, await paperBehind(out, page)), out.reach),
  )
}
async function sheetPng(out: PagesOut, page: PageNode, number: number): Promise<Uint8Array | null> {
  const paper = await paperAt(out, page)
  const svg = await inlinedSvg(pageSvg(out, page, number, true, null, !paper), out.reach)
  const under = paper ? () => paperUnder(paper.at, paper.number) : null
  return svgToPng(svg, page.width, page.height, under)
}
export async function pagePng(given: PagesOut, number: number): Promise<{ bytes: Uint8Array; page: PageNode } | null> {
  const page = pagesOf(given.canvas)[number - 1]
  if (!page) return null
  const bytes = await sheetPng(await laidOf(given), page, number)
  return bytes ? { bytes, page } : null
}
export async function exportPagesPng(given: PagesOut, answer: DialogAnswer | undefined) {
  const out = await laidOf(given)
  return zipped(out, 'png', answer, (page, number) => sheetPng(out, page, number))
}
export async function exportPagesPdf(out: PagesOut, answer: DialogAnswer | undefined) {
  const bytes = await pagesPdf(out)
  if (!bytes) return
  return deliver(`${stem(out.name)}.pdf`, 'pdf', 'PDF', { bytes, mime: 'application/pdf' }, answer)
}
export async function pagesPdf(given: PagesOut): Promise<Uint8Array | null> {
  const pages = sheetsOf(pagesOf(given.canvas))
  if (!pages.length) return null
  const out = await laidOf(given)
  const lib = await import('pdf-lib')
  const { BlendMode, degrees, PDFDocument } = lib
  const papers = new Set(pages.map((page) => page.file).filter((one): one is string => !!one))
  const source = papers.size === 1 ? [...papers][0] : null
  const at = source ? { file: source, note: out.path, root: out.root, shared: out.shared ?? null } : null
  const bytes = at && (await paperBytesOf(at, out.reach))
  const opened = bytes ? await PDFDocument.load(bytes, { ignoreEncryption: true }) : null
  if (opened?.isEncrypted) {
    saidLocked()
    return null
  }
  const doc = opened ?? (await PDFDocument.create())
  const kept = opened ? await doc.copyPages(doc, doc.getPageIndices()) : []
  const used = new Set<number>()
  const carried = doc.getPageCount()
  const fonts = facesFor(lib, doc)
  const glyphs = new Set((await fonts({ weight: 400, italic: false, mono: false })).getCharacterSet())
  const palette = whitened(out.palette)
  for (const [at, page] of pages.entries()) {
    const from = page.page !== undefined && page.page >= 1 && page.page <= carried ? page.page : null
    const copy = from === null ? undefined : used.has(from) ? (await doc.copyPages(doc, [from - 1]))[0] : kept[from - 1]
    if (from !== null && copy) used.add(from)
    const sheet = copy
      ? doc.insertPage(carried + at, copy)
      : doc.insertPage(carried + at, [page.width / PDF_TO_CSS, page.height / PDF_TO_CSS])
    const box = sheet.getCropBox()
    const turn = ((sheet.getRotation().angle % 360) + 360) % 360
    const scale = (turn % 180 ? box.height : box.width) / page.width
    const x = box.x + (turn >= 180 ? box.width : 0)
    const y = box.y + (turn === 0 || turn === 270 ? box.height : 0)
    const ruled = from === null && page.pattern !== 'blank'
    const cards = cardsOn(out.canvas, page)
    const pictures: (Placed | null)[] = []
    for (const card of cards) pictures.push(await cardPdf(doc, card, out, palette, glyphs))
    if (ruled || cards.length) {
      sheet.pushOperators(
        lib.pushGraphicsState(),
        lib.translate(x, y),
        lib.rotateDegrees(turn),
        lib.scale(scale, scale),
        lib.rectangle(0, -page.height, page.width, page.height),
        lib.clip(),
        lib.endPath(),
      )
      if (ruled) {
        const place = placeOf(scale, turn, x, y)
        sheet.pushOperators(...rulingPdf(lib, doc, sheet, page, palette, place))
      }
      for (const [index, card] of cards.entries()) {
        const placed = pictures[index]
        if (placed) {
          const { image, box } = placed
          sheet.drawImage(image, {
            x: box.x - page.x,
            y: -(box.y - page.y + box.height),
            width: box.width,
            height: box.height,
          })
        } else if (card.type === 'text') {
          await wordsPdf(lib, sheet, fonts, card, out.laid?.get(card.id) ?? NOT_LAID, page, palette)
        }
      }
      sheet.pushOperators(lib.popGraphicsState())
    }
    for (const stroke of strokesOn(page, out.canvas.ink)) {
      const ring = outlineOf(stroke)
      if (ring.length < 2) continue
      const path = ring
        .map((point, index) => {
          const x = (point.x - page.x).toFixed(2)
          const y = (point.y - page.y).toFixed(2)
          return `${index === 0 ? 'M' : 'L'} ${x} ${y}`
        })
        .join(' ')
      sheet.drawSvgPath(`${path} Z`, {
        x,
        y,
        rotate: degrees(turn),
        scale,
        color: rgbOf(lib, inkColour(stroke.color, palette)),
        opacity: inkOpacity(stroke),
        borderWidth: 0,
        ...(INK_STYLES[stroke.tool].multiply ? { blendMode: BlendMode.Multiply } : {}),
      })
    }
  }
  for (let index = carried - 1; index >= 0; index -= 1) doc.removePage(index)
  return new Uint8Array(await doc.save())
}
const NOT_LAID: Laid = { runs: [], ticks: [] }
type PdfLib = typeof import('pdf-lib')
type Sheet = import('pdf-lib').PDFPage
type Font = import('pdf-lib').PDFFont
type Six = [number, number, number, number, number, number]
function placeOf(scale: number, turn: number, x: number, y: number): Six {
  const cos = Math.round(Math.cos((turn * Math.PI) / 180))
  const sin = Math.round(Math.sin((turn * Math.PI) / 180))
  return [scale * cos, scale * sin, -scale * sin, scale * cos, x, y]
}
function rulingPdf(
  lib: PdfLib,
  doc: import('pdf-lib').PDFDocument,
  sheet: Sheet,
  page: PageNode,
  palette: Palette,
  place: Six,
): import('pdf-lib').PDFOperator[] {
  const ruling = rulingOf(page)
  if (!ruling) return []
  const { width, height } = ruling.size
  const bars = ruling.bars.map(([left, top, w, h]) => `${left} ${-(top + h)} ${w} ${h} re`)
  const colour = hexOf(palette.dot ?? '')
  const tile = doc.context.register(
    doc.context.stream(`${colour.r} ${colour.g} ${colour.b} rg ${bars.join(' ')} f`, {
      Type: 'Pattern',
      PatternType: 1,
      PaintType: 1,
      TilingType: 1,
      BBox: [0, -height, width, 0],
      XStep: width,
      YStep: height,
      Matrix: place,
      Resources: {},
    }),
  )
  const { Resources } = sheet.node.normalizedEntries()
  const named = lib.PDFName.of('Pattern')
  const patterns = Resources.lookupMaybe(named, lib.PDFDict) ?? doc.context.obj({})
  Resources.set(named, patterns)
  const key = patterns.uniqueKey('Ruling')
  patterns.set(key, tile)
  return [
    lib.PDFOperator.of(lib.PDFOperatorNames.NonStrokingColorspace, [named]),
    lib.PDFOperator.of(lib.PDFOperatorNames.NonStrokingColorN, [key]),
    lib.rectangle(0, -page.height, page.width, page.height),
    lib.fill(),
  ]
}
interface Placed {
  image: import('pdf-lib').PDFImage
  box: Box
}
async function cardPdf(
  doc: import('pdf-lib').PDFDocument,
  card: CanvasNode,
  out: PagesOut,
  palette: Palette,
  glyphs: ReadonlySet<number>,
): Promise<Placed | null> {
  const laid = out.laid?.get(card.id) ?? NOT_LAID
  if (card.type === 'text') {
    const spelled = laid.runs.every((run) => Array.from(run.text).every((one) => glyphs.has(one.codePointAt(0) ?? -1)))
    if (spelled) return null
  }
  const above = card.type === 'group' && card.label ? 24 : 0
  const box = { x: card.x, y: card.y - above, width: card.width, height: card.height + above }
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}"`,
    ` viewBox="${box.x} ${box.y} ${box.width} ${box.height}">`,
    `<style>${localFaces()}${styles(palette)}</style>`,
    card.type === 'text' ? laidSvg(card, laid, palette) : drawnNode(card, palette, { ...out, plain: true }),
    '</svg>',
  ].join('')
  const png = await svgToPng(await inlinedSvg(svg, out.reach), box.width, box.height).catch(() => null)
  return png ? { image: await doc.embedPng(png), box } : null
}
function laidSvg(card: TextCard, { runs, ticks }: Laid, palette: Palette): string {
  const edge = edgeOf(card, palette)
  const d = framePath(card.x, card.y, card.width, card.height)
  const wash = card.color === undefined ? '' : `<path d="${d}" fill="${edge}" fill-opacity="0.09"/>`
  const frame = card.bare
    ? ''
    : `<path d="${d}" fill="${palette.surface ?? '#ffffff'}"/>${wash}<path d="${d}" fill="none" stroke="${edge}"/>`
  const halo = card.bare
    ? ` paint-order="stroke" stroke="${escapeAll(palette.bg ?? '#ffffff')}" stroke-width="3" stroke-linejoin="round"`
    : ''
  const boxes = ticks
    .map(
      (tick) =>
        `<path transform="translate(${round(card.x + tick.x)} ${round(card.y + tick.y)})" d="${tickPath(tick.done)}" fill="${escapeAll(tick.colour)}"/>`,
    )
    .join('')
  const lines = runs
    .map(
      (run) =>
        `<text font-family="${escapeAll(run.family)}" font-size="${run.size}" font-weight="${run.weight}"${run.italic ? ' font-style="italic"' : ''} fill="${escapeAll(run.colour)}"${halo} textLength="${round(run.width)}" lengthAdjust="spacingAndGlyphs"><tspan x="${round(card.x + run.x)}" y="${round(card.y + run.y)}">${escapeAll(run.text)}</tspan></text>`,
    )
    .join('')
  return `<g>${frame}<svg x="${card.x}" y="${card.y}" width="${card.width}" height="${card.height}" viewBox="${card.x} ${card.y} ${card.width} ${card.height}" overflow="hidden">${boxes}${lines}</svg></g>`
}
function round(value: number): number {
  return Math.round(value * 100) / 100
}
const edgeOf = ({ color }: TextCard, palette: Palette): string =>
  color === undefined ? (palette.line ?? '') : inkColour(color, palette)
function framePath(x: number, y: number, width: number, height: number): string {
  const r = 8
  const [l, t, rt, b] = [x + 0.5, y + 0.5, x + width - 0.5, y + height - 0.5]
  return [
    `M ${l + r} ${t} L ${rt - r} ${t} Q ${rt} ${t} ${rt} ${t + r}`,
    `L ${rt} ${b - r} Q ${rt} ${b} ${rt - r} ${b}`,
    `L ${l + r} ${b} Q ${l} ${b} ${l} ${b - r}`,
    `L ${l} ${t + r} Q ${l} ${t} ${l + r} ${t} Z`,
  ].join(' ')
}
function facesFor(lib: PdfLib, doc: import('pdf-lib').PDFDocument) {
  const embedded = new Map<string, Promise<Font>>()
  return (run: Pick<Run, 'weight' | 'italic' | 'mono'>): Promise<Font> => {
    const face = run.mono ? 'Courier' : 'Helvetica'
    const name = lib.StandardFonts[`${face}${run.weight >= 600 ? 'Bold' : ''}${run.italic ? 'Oblique' : ''}`]
    let font = embedded.get(name)
    if (!font) embedded.set(name, (font = doc.embedFont(name)))
    return font
  }
}
async function wordsPdf(
  lib: PdfLib,
  sheet: Sheet,
  fonts: (run: Run) => Promise<Font>,
  card: TextCard,
  { runs, ticks }: Laid,
  page: PageNode,
  palette: Palette,
) {
  const left = card.x - page.x
  const top = card.y - page.y
  sheet.pushOperators(
    lib.pushGraphicsState(),
    lib.rectangle(left, -(top + card.height), card.width, card.height),
    lib.clip(),
    lib.endPath(),
  )
  if (!card.bare) {
    const edge = rgbOf(lib, edgeOf(card, palette))
    const d = framePath(left, top, card.width, card.height)
    const draw = (how: object) => sheet.drawSvgPath(d, { x: 0, y: 0, ...how })
    draw({ color: rgbOf(lib, '#ffffff'), borderWidth: 0 })
    if (card.color !== undefined) draw({ color: edge, opacity: 0.09, borderWidth: 0 })
    draw({ borderColor: edge, borderWidth: 1 })
  }
  for (const { done, x, y, colour } of ticks) {
    sheet.drawSvgPath(tickPath(done), { x: left + x, y: -(top + y), color: rgbOf(lib, colour), borderWidth: 0 })
  }
  for (const run of runs) {
    const font = await fonts(run)
    const glyphs = new Set(font.getCharacterSet())
    const text = Array.from(run.text)
      .filter((one) => glyphs.has(one.codePointAt(0) ?? -1))
      .join('')
    if (!text.trim()) continue
    const natural = font.widthOfTextAtSize(text, run.size)
    const squeeze = natural > 0 ? (run.width / natural) * 100 : 100
    const colour = hexOf(run.colour)
    const key = sheet.node.newFontDictionary(font.name, font.ref)
    sheet.pushOperators(
      lib.pushGraphicsState(),
      lib.setFillingRgbColor(colour.r, colour.g, colour.b),
      lib.beginText(),
      lib.setFontAndSize(key, run.size),
      lib.setCharacterSqueeze(round(squeeze)),
      lib.setTextMatrix(1, 0, 0, 1, round(left + run.x), round(-(top + run.y))),
      lib.showText(font.encodeText(text)),
      lib.endText(),
      lib.popGraphicsState(),
    )
  }
  sheet.pushOperators(lib.popGraphicsState())
}
function rgbOf(lib: PdfLib, colour: string) {
  const { r, g, b } = hexOf(colour)
  return lib.rgb(r, g, b)
}
const PRINT_SCALE = 2
export async function printPages(out: PagesOut): Promise<void> {
  const bytes = await pagesPdf(out)
  if (!bytes) return
  const library = await pdfjs()
  const task = loading(library, bytes)
  const doc = await task.promise
  const texts: string[] = []
  const pictures = new Map<string, Blob>()
  const sizes: Size[] = []
  try {
    for (let number = 1; number <= doc.numPages; number += 1) {
      const page = await doc.getPage(number)
      const natural = page.getViewport({ scale: PDF_TO_CSS })
      const sharp = sharpness(natural.width, natural.height, PRINT_SCALE)
      const viewport = page.getViewport({ scale: PDF_TO_CSS * sharp })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      const context = canvas.getContext('2d')
      if (context) {
        await page.render({ canvas, canvasContext: context, viewport }).promise
        const width = Math.round(natural.width)
        const height = Math.round(natural.height)
        const name = `page:${String(number)}`
        pictures.set(name, await pngOf(canvas))
        texts.push(
          `<div class="sheet ${sizeName(sizes, { width, height })}"><img src="${name}" alt="Page ${pictures.size}" width="${width}" height="${height}"></div>`,
        )
        canvas.width = 0
        canvas.height = 0
      }
      page.cleanup()
    }
  } finally {
    await task.destroy().catch(() => undefined)
  }
  const first = sizes[0]
  if (!first) return
  const html = [
    '<!doctype html><html><head><meta charset="utf-8">',
    `<title>${escapeAll(stem(out.name))}</title><style>`,
    sheetStyle(sizes),
    '</style></head><body>',
    ...texts,
    '</body></html>',
  ].join('')
  const page = { width: first.width / 96, height: first.height / 96, margin: 0, landscape: false }
  await printSheet({ html, pictures, missing: [], page })
}
interface Size {
  width: number
  height: number
}
function sizeName(sizes: Size[], size: Size): string {
  let at = sizes.findIndex((one) => one.width === size.width && one.height === size.height)
  if (at < 0) at = sizes.push(size) - 1
  return `s${String(at)}`
}
export function sheetStyle(sizes: readonly Size[]): string {
  const first = sizes[0]
  return [
    first ? `@page{size:${first.width}px ${first.height}px;margin:0}` : '',
    'html,body{margin:0;padding:0;background:#fff}',
    '.sheet{display:flex;align-items:center;justify-content:center;break-after:page;overflow:hidden}',
    '.sheet:last-child{break-after:auto}',
    'img{display:block;max-width:100%;max-height:100%}',
    ...sizes.map(
      (size, at) =>
        `@page s${String(at)}{size:${size.width}px ${size.height}px;margin:0}.s${String(at)}{page:s${String(at)};width:${size.width}px;height:${size.height}px}`,
    ),
  ].join('')
}
async function pngOf(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png')
  })
  if (!blob) throw new Error('a page could not be turned into a picture')
  return blob
}
function hexOf(colour: string): { r: number; g: number; b: number } {
  const said = cssColour(colour.trim())
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(said)
  if (rgb) {
    const [r, g, b] = rgb.slice(1, 4).map((one) => Math.min(255, Number(one)) / 255)
    return { r: r ?? 0, g: g ?? 0, b: b ?? 0 }
  }
  const found = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(said)
  if (!found?.[1]) return { r: 0, g: 0, b: 0 }
  const six = found[1].length === 3 ? found[1].replace(/./g, '$&$&') : found[1]
  const part = (at: number) => Number.parseInt(six.slice(at, at + 2), 16) / 255
  return { r: part(0), g: part(2), b: part(4) }
}
