import { penWidth } from '../../pen-button/src/api'
import { Kept, isRecord } from '../../platform/src/api'
import { clampOpacity, type InkTool, isInkTool } from '@orden/markdown/canvas'
import { INK_STYLES, DEFAULT_INK } from '../../plane/src/api'

export interface Nib {
  tool: InkTool
  size: number
  opacity: number
  colour: string
}
const DOCKS = ['top', 'bottom', 'left', 'right'] as const
export type Dock = (typeof DOCKS)[number]
export interface BarRoom {
  dock: Dock
  thick: number
}
export const upright = (dock: Dock): boolean => dock === 'left' || dock === 'right'
export function carriedMiddle(at: number, from: number, middle: number, size: number): number {
  if (at < from) return (at * middle) / from
  return size - ((size - at) * (size - middle)) / (size - from)
}
export function nearestDock(held: Dock, at: { x: number; y: number }, width: number, height: number): Dock {
  const away = { left: at.x, right: width - at.x, top: at.y, bottom: height - at.y }
  const nearest = DOCKS.reduce((best, one) => (away[one] < away[best] ? one : best))
  return away[nearest] + Math.min(width, height) / 8 < away[held] ? nearest : held
}
export const MOST_RECENT = 6
export const LEAST_WIDTH = 0.5
export const MOST_WIDTH = 30
export const LEAST_RUB = 2
export const MOST_RUB = 64
const RUB = 10
const STROKE_RUB = 2
export function drawnWidth(size: number, scale: number): number {
  return penWidth.does === 'screen' ? Math.max(0.1, Math.round((size / scale) * 100) / 100) : size
}
export function shownWidth(size: number, scale: number): number {
  return penWidth.does === 'screen' ? Math.round(size * scale * 10) / 10 : size
}
function within(value: unknown, least: number, most: number, otherwise: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : otherwise
}
export function nibFor(tool: InkTool, colour = DEFAULT_INK): Nib {
  const style = INK_STYLES[tool]
  return { tool, size: style.size, opacity: style.opacity, colour }
}
interface Drawing {
  pens: Nib[]
  at: number
  recent: string[]
  dock: Dock
  shut: boolean
  area: boolean
  rub: number
  strokeRub: number
  straighten: boolean
  box: boolean
  partly: boolean
}
function oneNib(held: unknown): Nib[] {
  if (!isRecord(held) || !isInkTool(held.tool)) return []
  const own = nibFor(held.tool)
  return [
    {
      tool: held.tool,
      size: Math.round(within(held.size, LEAST_WIDTH, MOST_WIDTH, own.size) * 10) / 10,
      opacity: typeof held.opacity === 'number' ? clampOpacity(held.opacity) : own.opacity,
      colour: typeof held.colour === 'string' && held.colour ? held.colour : DEFAULT_INK,
    },
  ]
}
export function readPens(saved: unknown): Drawing {
  const held = isRecord(saved) ? saved : {}
  const kept = Array.isArray(held.pens) ? held.pens.flatMap(oneNib) : []
  const pens = (['pen', 'pencil', 'highlighter'] as const).map((tool, index) => kept[index] ?? nibFor(tool))
  return {
    pens,
    at: Math.trunc(within(held.at, 0, pens.length - 1, 0)),
    recent: Array.isArray(held.recent)
      ? held.recent.filter((one): one is string => typeof one === 'string').slice(0, MOST_RECENT)
      : [],
    dock: DOCKS.find((one) => one === held.dock) ?? 'bottom',
    shut: held.shut === true,
    area: held.area === true,
    rub: Math.round(within(held.rub, LEAST_RUB, MOST_RUB, RUB)),
    strokeRub: Math.round(within(held.strokeRub, LEAST_RUB, MOST_RUB, STROKE_RUB)),
    straighten: held.straighten !== false,
    box: held.box === true,
    partly: held.partly === true,
  }
}
class Pens {
  private readonly kept = new Kept('orden:pens', readPens)
  get held(): Drawing {
    return this.kept.value
  }
  get current(): Nib {
    return this.held.pens[this.held.at] ?? nibFor('pen')
  }
  get eraser(): { whole: boolean; size: number; stroke: number } {
    const { area, rub, strokeRub } = this.held
    return { whole: !area, size: rub, stroke: strokeRub }
  }
  keep(changed: Partial<Drawing>) {
    this.kept.change((held) => readPens({ ...held, ...changed }))
  }
  set(changed: Partial<Nib>, kept = true) {
    const { at, recent } = this.held
    const next = { ...this.current, ...changed }
    const mixed = kept && changed.colour?.startsWith('#') ? [changed.colour] : []
    const known = mixed.every((one) => recent.includes(one))
    if (known && JSON.stringify(next) === JSON.stringify(this.current)) return
    this.kept.change((held) =>
      readPens({
        ...held,
        pens: held.pens.map((pen, index) => (index === at ? { ...pen, ...changed } : pen)),
        recent: [...new Set([...mixed, ...held.recent])],
      }),
    )
  }
}
export const pens = new Pens()
