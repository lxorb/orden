import { drawnUnit, type InkPoint, type InkStroke } from '@orden/markdown/canvas'
import { coarse, curved } from './curve'
import { around, type Box, type Point, union } from './geometry'
import { INK_STYLES, type InkStyle } from './styles'

interface Stamp extends Point {
  half: number
  run: number
}
interface Step extends Point {
  long: number
}
interface Nib {
  side: (at: Stamp, along: Point) => Point
  end: (at: Stamp, along: Point) => Point[]
  turns: (at: Stamp, came: Step, goes: Step) => boolean
}
export interface Piece {
  rings: Point[][]
  box: Box | null
}
const CAP = [72, 36, 0, -36, -72].map((degrees) => {
  const turn = (degrees * Math.PI) / 180
  const far = 1 / Math.cos(Math.PI / 10)
  return { along: Math.cos(turn) * far, across: Math.sin(turn) * far }
})
const SHARP = 0.5
const round: Nib = {
  side: ({ x, y, half }, along) => ({ x: x - along.y * half, y: y + along.x * half }),
  end: ({ x, y, half }, along) =>
    CAP.map((one) => ({
      x: x + (along.x * one.along + along.y * one.across) * half,
      y: y + (along.y * one.along - along.x * one.across) * half,
    })),
  turns: ({ half }, came, goes) => {
    const straight = came.x * goes.x + came.y * goes.y
    if (straight < SHARP) return true
    return half * Math.sqrt((1 - straight) / (1 + straight)) > Math.min(came.long, goes.long) / 2
  },
}
const DEPTH = 0.16
function flat(degrees: number, size: number): Nib {
  const angle = (degrees * Math.PI) / 180
  const [ax, ay] = [Math.cos(angle), Math.sin(angle)]
  const depth = (size * DEPTH) / 2
  const side = (value: number): number => (value >= 0 ? 1 : -1)
  const over = (along: Point): number => side(along.x * ay - along.y * ax)
  const corner = ({ x, y, half }: Stamp, wide: number, deep: number): Point => ({
    x: x + ax * half * wide - ay * depth * deep,
    y: y + ay * half * wide + ax * depth * deep,
  })
  return {
    side: (at, along) => corner(at, over(along), side(along.x * ax + along.y * ay)),
    end: (at, along) => {
      const deep = side(along.y * ax - along.x * ay)
      const [first, last] = [corner(at, -over(along), deep), corner(at, over(along), deep)]
      return [first, first, last, last]
    },
    turns: (_at, came, goes) => over(came) !== over(goes),
  }
}
const back = ({ x, y }: Point): Point => ({ x: -x, y: -y })
function halfway(came: Step, goes: Step): Point {
  const [x, y] = [came.x + goes.x, came.y + goes.y]
  const long = Math.hypot(x, y)
  return { x: x / long, y: y / long }
}
function ringsOf(stamps: readonly Stamp[], nib: Nib): Point[][] {
  const steps = stamps.slice(1).map((to, index): Step => {
    const from = stamps[index] ?? to
    const long = Math.hypot(to.x - from.x, to.y - from.y)
    return { x: (to.x - from.x) / long, y: (to.y - from.y) / long, long }
  })
  const rings: Point[][] = []
  let begin: Point[] = []
  let there: Point[] = []
  let here: Point[] = []
  for (const [index, at] of stamps.entries()) {
    const came = steps[index - 1]
    const goes = steps[index]
    if (came && goes && !nib.turns(at, came, goes)) {
      const along = halfway(came, goes)
      there.push(nib.side(at, along))
      here.push(nib.side(at, back(along)))
      continue
    }
    if (came) rings.push([...begin, ...here, ...nib.end(at, came), ...there.reverse()])
    if (goes) begin = nib.end(at, back(goes))
    there = []
    here = []
  }
  return rings
}
function eased(points: readonly InkPoint[], most: number): InkPoint[] {
  return points.map((point, index) => {
    const before = points[index - 1]
    const after = points[index + 1]
    if (!before || !after) return point
    const x = (before.x - 2 * point.x + after.x) / 4
    const y = (before.y - 2 * point.y + after.y) / 4
    const held = most / Math.max(most, Math.hypot(x, y))
    const pressure = (before.pressure + 2 * point.pressure + after.pressure) / 4
    return { ...point, x: point.x + x * held, y: point.y + y * held, pressure }
  })
}
export const TAP = 2
export const APART = 1.5
const KEPT = 1.2
const EASED = 0.35
const CLOSE = 0.05
const HAIR = 0.4
const LEAD = 2
const PIECE = 32
const apart = (from: Point, to: Point): number => Math.hypot(to.x - from.x, to.y - from.y)
export class Outline {
  readonly pieces: Piece[] = []
  readonly #style: InkStyle
  readonly #size: number
  readonly #unit: number
  readonly #taper: number
  readonly #lead: number
  readonly #nib: Nib
  readonly #kept: InkPoint[] = []
  readonly #stamps: Stamp[] = []
  #seen = 0
  #last: InkPoint | undefined
  #curved = 0
  #sure = 0
  #closed = 0
  constructor({ tool, size, unit }: Omit<InkStroke, 'points' | 'id' | 'color'>) {
    this.#style = INK_STYLES[tool]
    this.#size = size
    this.#unit = drawnUnit(unit)
    this.#taper = (this.#style.taper * size) / this.#style.size
    this.#lead = LEAD * Math.max(this.#taper, size)
    this.#nib = this.#style.nib === null ? round : flat(this.#style.nib, size)
  }
  get rings(): Point[][] {
    return this.pieces.flatMap((piece) => piece.rings)
  }
  get box(): Box | null {
    return this.pieces.reduce<Box | null>((all, one) => union(all, one.box), null)
  }
  grows(points: readonly InkPoint[]): boolean {
    return this.#seen === 0 || points[this.#seen - 1] === this.#last
  }
  follow(points: readonly InkPoint[]): Box | null {
    const tip = points.at(-1)
    if (!tip) return null
    for (; this.#seen < points.length - 1; this.#seen++) this.#keep(points[this.#seen] ?? tip)
    this.#last = points[this.#seen - 1]
    this.#bend(tip)
    const grown = this.pieces.splice(this.#closed).reduce<Box | null>((all, one) => union(all, one.box), null)
    const many = Math.max(1, Math.ceil((this.#stamps.length - 1) / PIECE))
    while (this.pieces.length < many) this.pieces.push(this.#pieceAt(this.pieces.length))
    const dirty = this.pieces.slice(this.#closed).reduce((all, one) => union(all, one.box), grown)
    while (this.#settled(this.#closed)) this.#closed++
    return dirty
  }
  #keep(point: InkPoint) {
    const last = this.#kept.at(-1)
    if (!last || apart(last, point) >= KEPT * this.#unit) this.#kept.push(point)
  }
  #bend(tip: InkPoint) {
    const { eases, thinning } = this.#style
    const from = Math.max(0, this.#curved - eases - 2)
    let row = [...this.#kept.slice(from), tip]
    for (let one = 0; one < eases; one++) row = eased(row, EASED * this.#unit)
    this.#stamps.length = this.#sure
    const final = this.#kept.length - 2 - eases
    for (let at = this.#curved; at < from + row.length; at++) {
      curved(row, at - from, coarse(this.#size, this.#unit), ({ x, y, pressure }) => {
        const last = this.#stamps.at(-1)
        const step = last ? apart(last, { x, y }) : 0
        if (last && step < CLOSE * this.#unit) return
        this.#stamps.push({
          x,
          y,
          run: (last?.run ?? 0) + step,
          half: this.#size * (0.5 - thinning * (0.5 - pressure)),
        })
      })
      if (at > final) continue
      this.#curved = at + 1
      this.#sure = this.#stamps.length
    }
  }
  #thinned(at: Stamp): Stamp {
    const whole = this.#stamps.at(-1)?.run ?? 0
    const start = this.#taper ? Math.min(1, at.run / this.#taper) : 1
    const end = this.#taper ? Math.min(1, (whole - at.run) / this.#taper) : 1
    const half = at.half * Math.min(start * (2 - start), 1 + (end - 1) ** 3)
    const dot = this.#size / 2
    return { ...at, half: dot + (Math.max(HAIR * this.#unit, half) - dot) * Math.min(1, whole / this.#lead) }
  }
  #pieceAt(index: number): Piece {
    const stamps = this.#stamps.slice(index * PIECE, (index + 1) * PIECE + 1).map((at) => this.#thinned(at))
    const [only] = stamps
    const rings = stamps.length === 1 && only ? [this.#dot(only)] : ringsOf(stamps, this.#nib)
    return { rings, box: around(rings.flat()) }
  }
  #dot(at: Stamp): Point[] {
    const angle = (((this.#style.nib ?? 0) + 90) * Math.PI) / 180
    const along = { x: Math.cos(angle), y: Math.sin(angle) }
    return [...this.#nib.end(at, along), ...this.#nib.end(at, back(along))]
  }
  #settled(index: number): boolean {
    const last = (index + 1) * PIECE
    const end = this.#stamps[last]
    const whole = this.#stamps.at(-1)?.run ?? 0
    return !!end && last < this.#sure && whole - end.run >= this.#taper && whole >= this.#lead
  }
}
export function outlineOf(stroke: InkStroke): Point[][] {
  const outline = new Outline(stroke)
  outline.follow(stroke.points)
  return outline.rings
}
