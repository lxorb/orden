import type { InkStroke } from '@orden/markdown/canvas'
import { equal } from '@orden/markdown/canvas-diff'
import {
  bounds,
  type Box,
  strokeBox,
  fillInk,
  firstSeen,
  grown,
  outlined,
  outlinePicked,
  PICKED_REACH,
  type Paintable,
  type Palette,
  pathOf,
  plain,
  rectBetween,
  seen,
  type View,
  wipe,
} from '../../plane/src/api'
import { cellsUnder, InkIndex, keyOf } from './ink-grid'

export const TILE = 512
export const BLEED = 1
export const SIDE = TILE + 2 * BLEED
export const FILLED_A_FRAME = 2048
export const OUTLINE_WEIGHT = 8
export const FILE_WEIGHT = 0.25
const FRAME_TIME = 6
const KEPT = 2
const SPARE = 16
const MOST_PATCHES = 8
const PICKED_LINE = 1.5
export interface Surface {
  image: unknown
  context: Paintable
}
export interface Shelf {
  make(): Surface | null
  put(surface: Surface, across: number, down: number): void
  drop(surface: Surface): void
  show(on: boolean): void
  remove(): void
}
interface Spot {
  across: number
  down: number
}
interface Tile extends Spot {
  surface: Surface | null
  stale: boolean
  patches: Box[]
  adds: InkStroke[]
  used: number
}
const NONE: ReadonlySet<string> = new Set()
const WHOLE: Box = { x: 0, y: 0, width: SIDE, height: SIDE }
const ACROSS = 4
const PIECES = Array.from({ length: ACROSS * ACROSS }, (_, at) => {
  const corner = (across: number, down: number) => ({
    x: Math.round((across * SIDE) / ACROSS),
    y: Math.round((down * SIDE) / ACROSS),
  })
  const [across, down] = [at % ACROSS, Math.floor(at / ACROSS)]
  return rectBetween(corner(across, down), corner(across + 1, down + 1))
})
export function patchOn({ across, down }: Spot, scale: number, box: Box, room = 1): Box | null {
  const [x, y] = [across * TILE - BLEED, down * TILE - BLEED]
  const left = Math.max(0, Math.floor(box.x * scale - x) - room)
  const top = Math.max(0, Math.floor(box.y * scale - y) - room)
  const width = Math.min(SIDE, Math.ceil((box.x + box.width) * scale - x) + room) - left
  const height = Math.min(SIDE, Math.ceil((box.y + box.height) * scale - y) + room) - top
  return width > 0 && height > 0 ? { x: left, y: top, width, height } : null
}
export class Surfaces {
  readonly #spare: Surface[] = []
  constructor(readonly shelf: Shelf) {}
  take({ across, down }: Spot): Surface | null {
    const spare = this.#spare.pop()
    if (spare) wipe(spare.context, SIDE, SIDE)
    const surface = spare ?? this.shelf.make()
    if (surface) this.shelf.put(surface, across, down)
    return surface
  }
  give(surface: Surface) {
    this.shelf.drop(surface)
    if (this.#spare.length < SPARE) this.#spare.push(surface)
  }
}
class Level {
  readonly tiles = new Map<number, Tile>()
  readonly #surfaces: Surfaces
  constructor(
    readonly scale: number,
    readonly line: number,
    readonly shelf: Shelf,
  ) {
    this.#surfaces = new Surfaces(shelf)
  }
  tile = ({ across, down }: Spot) => this.tiles.get(keyOf(across, down))
  paints(tile: Tile): Paintable | null {
    tile.surface ??= this.#surfaces.take(tile)
    return tile.surface?.context ?? null
  }
  release(tile: Tile) {
    if (tile.surface) this.#surfaces.give(tile.surface)
    tile.surface = null
  }
  under(box: Box): Tile[] {
    const under = cellsUnder(grown(box, (BLEED + 1) / this.scale), TILE / this.scale)
    if (under.count > this.tiles.size) return [...this.tiles.values()]
    const out: Tile[] = []
    under.each((across, down) => {
      const tile = this.tile({ across, down })
      if (tile) out.push(tile)
    })
    return out
  }
}
const owes = (tile: Tile | undefined): boolean => !tile || tile.stale || tile.patches.length > 0
function urgency(tile: Tile | undefined): number {
  if (!tile) return 1
  if (tile.patches.length) return 0
  return tile.stale ? 2 : 3
}
function sameOrder(was: ReadonlyMap<string, number>, now: ReadonlyMap<string, number>): boolean {
  const places = [...now.keys()].flatMap((kind) => was.get(kind) ?? [])
  return places.every((at, index) => index === 0 || at > (places[index - 1] ?? 0))
}
export class InkTiles {
  readonly #make: (scale: number) => Shelf
  readonly #index = new InkIndex()
  #strokes: readonly InkStroke[] = []
  #order = new Map<string, number>()
  #palette: Palette = {}
  #picked = NONE
  #shown: Level | null = null
  #next: Level | null = null
  #repaints = 0
  constructor(make: (scale: number) => Shelf) {
    this.#make = make
  }
  get scale(): number {
    return this.#shown?.scale ?? 0
  }
  get wanted(): number {
    return (this.#next ?? this.#shown)?.scale ?? 0
  }
  paint(
    strokes: readonly InkStroke[],
    view: View,
    palette: Palette,
    picked = NONE,
    scale = view.camera.scale * view.ratio,
    budget = FRAME_TIME,
  ): boolean {
    this.#repaints++
    const level = this.#at(scale, view.ratio)
    if (!equal(palette, this.#palette)) this.#stale()
    this.#palette = palette
    if (strokes !== this.#strokes) this.#follow(strokes)
    if (picked !== this.#picked) this.#pick(picked)
    const filed = this.#index.file(FILLED_A_FRAME / FILE_WEIGHT)
    if (this.#index.waiting) return true
    const wanted = wantedBy(view, level.scale)
    const pending = this.#fill(level, wanted, budget, filed * FILE_WEIGHT)
    if (level === this.#next) this.#swap(level, wanted, view)
    this.#letGo(level, wanted)
    return pending
  }
  remove() {
    for (const level of this.#levels()) level.shelf.remove()
    this.#shown = null
    this.#next = null
  }
  #levels(): Level[] {
    return [this.#shown, this.#next].filter((one) => one !== null)
  }
  #stale() {
    for (const level of this.#levels()) for (const tile of level.tiles.values()) tile.stale = true
  }
  #at(scale: number, ratio: number): Level {
    if (this.#next?.scale === scale) return this.#next
    this.#next?.shelf.remove()
    this.#next = null
    if (this.#shown?.scale === scale) return this.#shown
    const made = new Level(scale, (PICKED_LINE * ratio) / scale, this.#make(scale))
    made.shelf.show(!this.#shown)
    if (this.#shown) this.#next = made
    else this.#shown = made
    return made
  }
  #swap(level: Level, wanted: readonly Spot[], view: View) {
    if (wanted.some((spot) => owes(level.tile(spot)))) {
      if (this.#shown) this.#mend(this.#shown, wantedBy(view, this.#shown.scale))
      return
    }
    this.#shown?.shelf.remove()
    level.shelf.show(true)
    this.#shown = level
    this.#next = null
  }
  #mend(level: Level, wanted: readonly Spot[]) {
    for (const spot of wanted) {
      const tile = level.tile(spot)
      if (!tile) continue
      for (const patch of tile.patches) this.#repair(level, tile, patch, this.#members(level, tile, patch))
      tile.patches = []
      tile.adds = []
    }
  }
  #members(level: Level, { across, down }: Spot, patch: Box): readonly InkStroke[] {
    const { scale, line } = level
    const box = {
      x: (across * TILE + patch.x - BLEED - 1) / scale,
      y: (down * TILE + patch.y - BLEED - 1) / scale,
      width: (patch.width + 2) / scale,
      height: (patch.height + 2) / scale,
    }
    return this.#index.near(this.#strokes, this.#picked.size ? grown(box, line * PICKED_REACH) : box)
  }
  #mark(stroke: InkStroke, adds: boolean, ringed = this.#picked.has(stroke.id)) {
    for (const level of this.#levels()) {
      const box = ringed ? grown(strokeBox(stroke), level.line * PICKED_REACH) : strokeBox(stroke)
      for (const tile of level.under(box)) {
        const patch = patchOn(tile, level.scale, box)
        if (!patch) continue
        tile.patches.push(patch)
        const whole = tile.patches.length > MOST_PATCHES && bounds(tile.patches)
        if (whole) tile.patches = [whole]
        if (adds) tile.adds.push(stroke)
      }
    }
  }
  #pick(picked: ReadonlySet<string>) {
    const was = this.#picked
    this.#picked = picked
    if (!was.size && !picked.size) return
    for (const stroke of this.#strokes) {
      if (was.has(stroke.id) !== picked.has(stroke.id)) this.#mark(stroke, false, true)
    }
  }
  #follow(strokes: readonly InkStroke[]) {
    this.#strokes = strokes
    const { gone, added } = this.#index.follow(strokes)
    const order = firstSeen(strokes)
    if (!sameOrder(this.#order, order)) this.#stale()
    this.#order = order
    if (!this.#levels().some((level) => level.tiles.size)) return
    for (const stroke of gone) this.#mark(stroke, false)
    for (const stroke of added) this.#mark(stroke, true)
  }
  #fill(level: Level, wanted: readonly Spot[], budget: number, spent: number): boolean {
    const started = performance.now()
    const affords = (cost: number) => !spent || (spent + cost <= FILLED_A_FRAME && performance.now() - started < budget)
    const painted = (tile: Tile, patch: Box, members: readonly InkStroke[]): boolean => {
      for (const stroke of members) {
        if (outlined(stroke)) continue
        if (!affords(OUTLINE_WEIGHT)) return false
        pathOf(stroke)
        spent += OUTLINE_WEIGHT
      }
      if (!affords(members.length)) return false
      this.#repair(level, tile, patch, members)
      spent += members.length
      return true
    }
    const order = [...wanted].sort((one, other) => urgency(level.tile(one)) - urgency(level.tile(other)))
    for (const spot of order) {
      const tile = level.tile(spot)
      if (tile?.patches.length) {
        const left = tile.patches.findIndex((patch) => !painted(tile, patch, this.#members(level, tile, patch)))
        tile.patches = left < 0 ? [] : tile.patches.slice(left)
        if (left < 0) tile.adds = []
      } else if (!tile || tile.stale) {
        const members = this.#members(level, spot, WHOLE)
        const crowded = members.length > FILLED_A_FRAME / 2
        const begun = { ...spot, surface: tile?.surface ?? null, used: this.#repaints, stale: false, adds: [] }
        const made: Tile = { ...begun, patches: crowded ? [...PIECES] : [] }
        if (crowded || painted(made, WHOLE, members)) level.tiles.set(keyOf(spot.across, spot.down), made)
      }
    }
    for (const spot of wanted) {
      const tile = level.tile(spot)
      if (tile?.adds.length) this.#layOver(level, tile)
    }
    return wanted.some((spot) => owes(level.tile(spot)))
  }
  #ink(ctx: Paintable, level: Level, tile: Tile, patches: readonly Box[], members: readonly InkStroke[]) {
    const { scale, line } = level
    ctx.save()
    ctx.beginPath()
    for (const { x, y, width, height } of patches) ctx.rect(x, y, width, height)
    ctx.clip()
    ctx.setTransform(scale, 0, 0, scale, BLEED - tile.across * TILE, BLEED - tile.down * TILE)
    outlinePicked(ctx, members, this.#picked, line, this.#palette)
    fillInk(ctx, members, this.#palette, (kind) => this.#order.get(kind) ?? this.#order.size)
    ctx.restore()
    plain(ctx)
  }
  #repair(level: Level, tile: Tile, patch: Box, members: readonly InkStroke[]) {
    if (patch === WHOLE && !members.length) {
      level.release(tile)
      return
    }
    const ctx = level.paints(tile)
    if (!ctx) return
    plain(ctx)
    ctx.clearRect(patch.x, patch.y, patch.width, patch.height)
    if (members.length) this.#ink(ctx, level, tile, [patch], members)
  }
  #layOver(level: Level, tile: Tile) {
    const ctx = level.paints(tile)
    if (ctx) this.#ink(ctx, level, tile, tile.patches, tile.adds)
    tile.adds = []
  }
  #letGo(level: Level, wanted: readonly Spot[]) {
    for (const spot of wanted) {
      const tile = level.tile(spot)
      if (tile) tile.used = this.#repaints
    }
    const most = Math.max(16, wanted.length * KEPT)
    if (level.tiles.size <= most) return
    const oldest = [...level.tiles.entries()]
      .filter(([, tile]) => tile.used < this.#repaints)
      .sort(([, one], [, other]) => one.used - other.used)
    for (const [key, tile] of oldest.slice(0, level.tiles.size - most)) {
      level.release(tile)
      level.tiles.delete(key)
    }
  }
}
export function wantedBy(view: View, scale: number): Spot[] {
  const box = seen(view)
  const left = Math.floor((box.x * scale) / TILE)
  const right = Math.ceil(((box.x + box.width) * scale) / TILE) - 1
  const top = Math.floor((box.y * scale) / TILE)
  const bottom = Math.ceil(((box.y + box.height) * scale) / TILE) - 1
  const middleAcross = (view.camera.x * scale) / TILE - 0.5
  const middleDown = (view.camera.y * scale) / TILE - 0.5
  const out: (Spot & { far: number })[] = []
  for (let across = left; across <= right; across++) {
    for (let down = top; down <= bottom; down++) {
      out.push({ across, down, far: (across - middleAcross) ** 2 + (down - middleDown) ** 2 })
    }
  }
  return out.sort((one, other) => one.far - other.far)
}
