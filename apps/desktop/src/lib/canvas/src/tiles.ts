import type { InkStroke } from '@orden/markdown/canvas'
import { equal } from '@orden/markdown/canvas-diff'
import {
  bounds,
  type Box,
  BoxIndex,
  cellsUnder,
  strokeBox,
  fillInk,
  firstSeen,
  grown,
  keyOf,
  outlined,
  outlinePicked,
  overlaps,
  PICKED_REACH,
  type Point,
  type Paintable,
  type Palette,
  pathOf,
  plain,
  rectBetween,
  seen,
  type View,
  wipe,
} from '../../plane/src/api'
import { LiveInk } from './live-ink'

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
  bare: Box[]
  used: number
}
const NONE: ReadonlySet<string> = new Set()
const NOWHERE: readonly Box[] = []
const NOTHING: Point = { x: 0, y: 0 }
const ROOM = 2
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
function patchOn({ across, down }: Spot, scale: number, box: Box, room = 1): Box | null {
  const [x, y] = [across * TILE - BLEED, down * TILE - BLEED]
  const left = Math.max(0, Math.floor(box.x * scale - x) - room)
  const top = Math.max(0, Math.floor(box.y * scale - y) - room)
  const width = Math.min(SIDE, Math.ceil((box.x + box.width) * scale - x) + room) - left
  const height = Math.min(SIDE, Math.ceil((box.y + box.height) * scale - y) + room) - top
  return width > 0 && height > 0 ? { x: left, y: top, width, height } : null
}
const onPlane = ({ across, down }: Spot, scale: number, patch: Box): Box => ({
  x: (across * TILE + patch.x - BLEED - 1) / scale,
  y: (down * TILE + patch.y - BLEED - 1) / scale,
  width: (patch.width + 2) / scale,
  height: (patch.height + 2) / scale,
})
function within({ across, down }: Spot, scale: number, piece: Box): Box {
  const at = (tile: number, px: number) => (tile * TILE + Math.min(Math.max(px - BLEED, 0), TILE)) / scale
  return rectBetween(
    { x: at(across, piece.x), y: at(down, piece.y) },
    { x: at(across, piece.x + piece.width), y: at(down, piece.y + piece.height) },
  )
}
const holds = (outer: Box, inner: Box): boolean =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height
class Surfaces {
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
  readonly #tiles = new Map<number, Tile>()
  readonly tiles: ReadonlyMap<number, Tile> = this.#tiles
  #standing: readonly Box[] | null = null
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
  keep(tile: Tile) {
    this.#tiles.set(keyOf(tile.across, tile.down), tile)
    this.#standing = null
  }
  drop(tile: Tile) {
    this.release(tile)
    this.#tiles.delete(keyOf(tile.across, tile.down))
    this.#standing = null
  }
  stands(tile: Tile, patch: Box) {
    const bare = tile.bare.filter((piece) => !holds(patch, piece))
    if (bare.length === tile.bare.length) return
    tile.bare = bare
    this.#standing = null
  }
  get standing(): readonly Box[] {
    return (this.#standing ??= [...this.tiles.values()].flatMap((tile) => {
      const pieces = tile.bare.length ? PIECES.filter((piece) => !tile.bare.includes(piece)) : [WHOLE]
      return pieces.map((piece) => within(tile, this.scale, piece))
    }))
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
  readonly #index = new BoxIndex(strokeBox)
  #strokes: readonly InkStroke[] = []
  #order = firstSeen([])
  #palette: Palette = {}
  #picked = NONE
  readonly #live = new LiveInk()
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
    beyond: Point = NOTHING,
  ): boolean {
    this.#repaints++
    if (!equal(palette, this.#palette)) this.remove()
    this.#palette = palette
    const level = this.#at(scale, view.ratio)
    if (strokes !== this.#strokes) this.#follow(strokes)
    if (picked !== this.#picked) this.#pick(picked)
    const filed = this.#index.file(FILLED_A_FRAME / FILE_WEIGHT)
    if (this.#index.waiting) return true
    const wanted = wantedBy(view, level.scale, beyond)
    const pending = this.#fill(level, wanted, budget, filed * FILE_WEIGHT)
    if (level === this.#next) this.#swap(level, view)
    this.#letGo(level, wanted)
    return pending
  }
  drawn(): readonly Box[] {
    return this.#shown?.standing ?? NOWHERE
  }
  write(stroke: InkStroke) {
    const changed = this.#live.follow(stroke)
    if (!changed) return
    for (const level of this.#levels()) {
      cellsUnder(grown(changed, (ROOM + BLEED) / level.scale), TILE / level.scale).each((across, down) => {
        const patch = patchOn({ across, down }, level.scale, changed, ROOM)
        if (!patch) return
        const tile = level.tile({ across, down }) ?? this.#begun(level, { across, down })
        this.#repair(level, tile, patch, this.#members(level, tile, patch))
      })
    }
  }
  lift(strokes: readonly InkStroke[]) {
    if (strokes !== this.#strokes) this.#follow(strokes)
    const { stroke } = this.#live
    const box = this.#live.follow(null)
    if (box && !(stroke && strokes.includes(stroke))) this.#owe(box)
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
  #begun(level: Level, { across, down }: Spot): Tile {
    const tile = { across, down, surface: null, used: this.#repaints, stale: false, patches: [...PIECES], bare: PIECES }
    level.keep(tile)
    return tile
  }
  #swap(level: Level, view: View) {
    if (wantedBy(view, level.scale).some((spot) => owes(level.tile(spot)))) {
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
    }
  }
  #members({ scale, line }: Level, tile: Spot, patch: Box): readonly InkStroke[] {
    const box = onPlane(tile, scale, patch)
    const near = this.#index.near(this.#strokes, this.#picked.size ? grown(box, line * PICKED_REACH) : box)
    const { stroke, box: written } = this.#live
    return stroke && written && overlaps(written, box) && !near.includes(stroke) ? [...near, stroke] : near
  }
  #mark(stroke: InkStroke, ringed = this.#picked.has(stroke.id)) {
    this.#owe(strokeBox(stroke), ringed ? PICKED_REACH : 0)
  }
  #owe(changed: Box, ring = 0) {
    for (const level of this.#levels()) {
      const box = grown(changed, level.line * ring)
      for (const tile of level.under(box)) {
        const patch = patchOn(tile, level.scale, box)
        if (!patch) continue
        tile.patches = [...tile.patches.filter((one) => !holds(patch, one)), patch]
        const whole = tile.patches.length > MOST_PATCHES && bounds(tile.patches)
        if (whole) tile.patches = [whole]
      }
    }
  }
  #pick(picked: ReadonlySet<string>) {
    const was = this.#picked
    this.#picked = picked
    if (!was.size && !picked.size) return
    for (const stroke of this.#strokes) {
      if (was.has(stroke.id) !== picked.has(stroke.id)) this.#mark(stroke, true)
    }
  }
  #follow(strokes: readonly InkStroke[]) {
    this.#strokes = strokes
    const { gone, added } = this.#index.follow(strokes)
    const order = firstSeen(strokes)
    if (!sameOrder(this.#order, order)) this.#stale()
    this.#order = order
    if (!this.#levels().some((level) => level.tiles.size)) return
    for (const stroke of [...gone, ...added]) {
      if (this.#live.goesOnIn(stroke)) this.write(stroke)
      else this.#mark(stroke)
    }
  }
  #fill(level: Level, wanted: readonly Spot[], budget: number, spent: number): boolean {
    const started = performance.now()
    const affords = (cost: number) => !spent || (spent + cost <= FILLED_A_FRAME && performance.now() - started < budget)
    const painted = (tile: Tile, patch: Box, members: readonly InkStroke[]): boolean => {
      for (const stroke of members) {
        if (stroke === this.#live.stroke || outlined(stroke)) continue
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
      } else if (!tile || tile.stale) {
        const members = this.#members(level, spot, WHOLE)
        const crowded = members.length > FILLED_A_FRAME / 2
        const made = tile ?? { ...spot, surface: null, used: this.#repaints, stale: false, patches: [], bare: PIECES }
        if (crowded) made.patches = [...PIECES]
        else if (!painted(made, WHOLE, members)) continue
        made.stale = false
        if (!tile) level.keep(made)
      }
    }
    return wanted.some((spot) => owes(level.tile(spot)))
  }
  #ink(ctx: Paintable, { scale, line }: Level, tile: Tile, patch: Box, members: readonly InkStroke[]) {
    const box = onPlane(tile, scale, patch)
    ctx.save()
    ctx.beginPath()
    ctx.rect(patch.x, patch.y, patch.width, patch.height)
    ctx.clip()
    ctx.setTransform(scale, 0, 0, scale, BLEED - tile.across * TILE, BLEED - tile.down * TILE)
    outlinePicked(ctx, members, this.#picked, line, this.#palette)
    fillInk(ctx, members, this.#palette, this.#order, (stroke) =>
      stroke === this.#live.stroke ? this.#live.over(box) : pathOf(stroke),
    )
    ctx.restore()
    plain(ctx)
  }
  #repair(level: Level, tile: Tile, patch: Box, members: readonly InkStroke[]) {
    level.stands(tile, patch)
    if (patch === WHOLE && !members.length) {
      level.release(tile)
      return
    }
    const ctx = level.paints(tile)
    if (!ctx) return
    plain(ctx)
    ctx.clearRect(patch.x, patch.y, patch.width, patch.height)
    if (members.length) this.#ink(ctx, level, tile, patch, members)
  }
  #letGo(level: Level, wanted: readonly Spot[]) {
    for (const spot of wanted) {
      const tile = level.tile(spot)
      if (tile) tile.used = this.#repaints
    }
    const most = Math.max(16, wanted.length * KEPT)
    if (level.tiles.size <= most) return
    const oldest = [...level.tiles.values()]
      .filter((tile) => tile.used < this.#repaints)
      .sort((one, other) => one.used - other.used)
    for (const tile of oldest.slice(0, level.tiles.size - most)) level.drop(tile)
  }
}
export function wantedBy(view: View, scale: number, beyond: Point = NOTHING): Spot[] {
  const box = seen({ ...view, width: view.width + 2 * beyond.x, height: view.height + 2 * beyond.y })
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
