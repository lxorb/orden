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
export const DOCKS = ['top', 'bottom', 'left', 'right'] as const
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
export function nearestDock(at: { x: number; y: number }, width: number, height: number): Dock {
  const away: [Dock, number][] = [
    ['left', at.x],
    ['right', Math.max(0, width - at.x)],
    ['top', at.y],
    ['bottom', Math.max(0, height - at.y)],
  ]
  let best: Dock = 'bottom'
  let least = Infinity
  for (const [dock, gap] of away) {
    if (gap >= least) continue
    least = gap
    best = dock
  }
  return best
}
export const PEN_SLOTS = 3
export const MOST_RECENT = 6
export const LEAST_WIDTH = 0.5
export const MOST_WIDTH = 30
export const LEAST_RUB = 2
export const MOST_RUB = 64
export const RUB = 10
export const STROKE_RUB = 2
export function drawnWidth(size: number, scale: number): number {
  return penWidth.does === 'screen' ? Math.max(0.1, Math.round((size / scale) * 100) / 100) : size
}
export function shownWidth(size: number, scale: number): number {
  return penWidth.does === 'screen' ? Math.round(size * scale * 10) / 10 : size
}
export function clampSize(value: number): number {
  if (!Number.isFinite(value)) return INK_STYLES.pen.size
  return Math.min(MOST_WIDTH, Math.max(LEAST_WIDTH, Math.round(value * 10) / 10))
}
export function clampRub(value: number): number {
  if (!Number.isFinite(value)) return RUB
  return Math.min(MOST_RUB, Math.max(LEAST_RUB, Math.round(value)))
}
export function nibFor(tool: InkTool, colour = DEFAULT_INK): Nib {
  const style = INK_STYLES[tool]
  return { tool, size: style.size, opacity: style.opacity, colour }
}
const three = (held: Nib[]): Nib[] =>
  [nibFor('pen'), nibFor('pencil'), nibFor('highlighter')].map((one, index) => held[index] ?? one)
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
  const style = INK_STYLES[held.tool]
  return [
    {
      tool: held.tool,
      size: typeof held.size === 'number' ? clampSize(held.size) : style.size,
      opacity: typeof held.opacity === 'number' ? clampOpacity(held.opacity) : style.opacity,
      colour: typeof held.colour === 'string' && held.colour ? held.colour : DEFAULT_INK,
    },
  ]
}
export function readPens(saved: unknown): Drawing {
  const held = isRecord(saved) ? saved : {}
  const pens = three(Array.isArray(held.pens) ? held.pens.flatMap(oneNib) : [])
  return {
    pens,
    at: typeof held.at === 'number' ? Math.min(Math.max(0, Math.trunc(held.at)), pens.length - 1) : 0,
    recent: Array.isArray(held.recent)
      ? held.recent.filter((one): one is string => typeof one === 'string').slice(0, MOST_RECENT)
      : [],
    dock: DOCKS.find((one) => one === held.dock) ?? 'bottom',
    shut: held.shut === true,
    area: held.area === true,
    rub: typeof held.rub === 'number' ? clampRub(held.rub) : RUB,
    strokeRub: typeof held.strokeRub === 'number' ? clampRub(held.strokeRub) : STROKE_RUB,
    straighten: held.straighten !== false,
    box: held.box === true,
    partly: held.partly === true,
  }
}
class Pens {
  private readonly kept = new Kept('orden:pens', readPens)
  get list(): Nib[] {
    return this.kept.value.pens
  }
  get at(): number {
    return this.kept.value.at
  }
  get recent(): string[] {
    return this.kept.value.recent
  }
  get dock(): Dock {
    return this.kept.value.dock
  }
  get shut(): boolean {
    return this.kept.value.shut
  }
  get whole(): boolean {
    return !this.kept.value.area
  }
  get rub(): number {
    return this.kept.value.rub
  }
  get strokeRub(): number {
    return this.kept.value.strokeRub
  }
  get straighten(): boolean {
    return this.kept.value.straighten
  }
  get box(): boolean {
    return this.kept.value.box
  }
  get partly(): boolean {
    return this.kept.value.partly
  }
  get current(): Nib {
    return this.list[this.at] ?? nibFor('pen')
  }
  get eraser(): { whole: boolean; size: number; stroke: number } {
    return { whole: this.whole, size: this.rub, stroke: this.strokeRub }
  }
  pick(index: number) {
    if (index < 0 || index >= this.list.length || index === this.at) return
    this.keep({ at: index })
  }
  set(changed: Partial<Nib>) {
    const { at } = this
    const one = this.list[at]
    if (!one) return
    const next: Nib = { ...one, ...changed }
    if (
      next.tool === one.tool &&
      next.size === one.size &&
      next.opacity === one.opacity &&
      next.colour === one.colour
    ) {
      return
    }
    const mixed = changed.colour?.startsWith('#') ? [changed.colour] : []
    this.kept.change((held) => ({
      ...held,
      pens: held.pens.map((pen, index) => (index === at ? { ...pen, ...changed } : pen)),
      recent: [...mixed, ...held.recent.filter((colour) => !mixed.includes(colour))].slice(0, MOST_RECENT),
    }))
  }
  fold(shut: boolean) {
    if (this.shut !== shut) this.keep({ shut })
  }
  dockTo(dock: Dock) {
    if (this.dock !== dock) this.keep({ dock })
  }
  rubbing({ whole, rub, strokeRub }: { whole?: boolean; rub?: number; strokeRub?: number }) {
    this.keep({
      ...(whole !== undefined && { area: !whole }),
      ...(rub !== undefined && { rub: clampRub(rub) }),
      ...(strokeRub !== undefined && { strokeRub: clampRub(strokeRub) }),
    })
  }
  catching(changed: { box?: boolean; partly?: boolean }) {
    this.keep(changed)
  }
  straightening(on: boolean) {
    if (this.straighten !== on) this.keep({ straighten: on })
  }
  private keep(changed: Partial<Drawing>) {
    this.kept.change((held) => ({ ...held, ...changed }))
  }
}
export const pens = new Pens()
