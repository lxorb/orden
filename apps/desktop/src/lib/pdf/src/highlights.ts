import { isRecord, isNumber, isString, tried } from '../../platform/src/api'

export { PDF_SIDECAR as SIDECAR } from '@orden/markdown/links'
const VERSION = 1
export type Quad = readonly [number, number, number, number, number, number, number, number]
export const COLOURS = ['var(--accent)', 'var(--success)', 'var(--callout-warning)'] as const
export interface Highlight {
  id: string
  page: number
  text: string
  quads: Quad[]
  colour: number
  created: number
}
export type Held = 'newer' | 'unreadable' | 'damaged'
export interface Sheet {
  version: number
  highlights: Highlight[]
  held?: Held
}
export const emptySheet = (): Sheet => ({ version: VERSION, highlights: [] })
export const leftAlone = (held: Held): Sheet => ({ version: VERSION, highlights: [], held })
export const frozen = (sheet: Sheet): Held | null => sheet.held ?? (sheet.version > VERSION ? 'newer' : null)
const isQuad = (value: unknown): value is Quad => Array.isArray(value) && value.length === 8 && value.every(isNumber)
function readHighlight(value: unknown): Highlight | null {
  if (!isRecord(value)) return null
  const quads = Array.isArray(value.quads) ? value.quads.filter(isQuad) : []
  const page = isNumber(value.page) ? Math.floor(value.page) : 0
  if (page < 1 || !quads.length) return null
  return {
    id: isString(value.id) && value.id ? value.id : `${page}-${quads[0]?.[0] ?? 0}`,
    page,
    text: isString(value.text) ? value.text : '',
    quads,
    colour: isNumber(value.colour) ? Math.min(Math.max(0, Math.floor(value.colour)), 2) : 0,
    created: isNumber(value.created) ? value.created : 0,
  }
}
export function readSheet(text: string): Sheet {
  if (!text.trim()) return emptySheet()
  const read = tried(() => ({ sheet: JSON.parse(text) as unknown }))
  if (!read) return leftAlone('damaged')
  const parsed = read.sheet
  if (!isRecord(parsed)) return emptySheet()
  const highlights = Array.isArray(parsed.highlights)
    ? parsed.highlights.map(readHighlight).filter((one): one is Highlight => one !== null)
    : []
  return {
    version: isNumber(parsed.version) ? parsed.version : VERSION,
    highlights: sorted(highlights),
  }
}
const sorted = (highlights: readonly Highlight[]): Highlight[] =>
  [...highlights].sort(
    (one, other) => one.page - other.page || one.created - other.created || (one.id < other.id ? -1 : 1),
  )
export function writeSheet(sheet: Sheet): string {
  if (!sheet.highlights.length) return ''
  return `${JSON.stringify({ version: VERSION, highlights: sorted(sheet.highlights) }, null, 2)}\n`
}
export interface Box {
  left: number
  top: number
  width: number
  height: number
}
export type Point = (x: number, y: number) => readonly [number, number]
export type Transform = readonly [number, number, number, number, number, number]
export const matrixOf = ([a = 1, b = 0, c = 0, d = 1, e = 0, f = 0]: readonly number[]): Transform => [a, b, c, d, e, f]
export function toViewport(matrix: Transform): Point {
  const [a, b, c, d, e, f] = matrix
  return (x, y) => [a * x + c * y + e, b * x + d * y + f]
}
export function boxOf(quad: Quad, toViewport: Point): Box {
  const [ax, ay, bx, by, cx, cy, dx, dy] = quad
  const corners = [toViewport(ax, ay), toViewport(bx, by), toViewport(cx, cy), toViewport(dx, dy)]
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  const least = (some: number[]) => some.reduce((one, other) => Math.min(one, other))
  const most = (some: number[]) => some.reduce((one, other) => Math.max(one, other))
  return { left: least(xs), top: least(ys), width: most(xs) - least(xs), height: most(ys) - least(ys) }
}
