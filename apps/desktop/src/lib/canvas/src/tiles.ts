import type { InkStroke } from '@orden/markdown/canvas'
import {
  type Box,
  strokeBox,
  fillInk,
  firstSeen,
  inkKind,
  outlined,
  outlinePicked,
  PICKED_REACH,
  type Paintable,
  type Palette,
  pathOf,
  plain,
  seen,
  type View,
  wipe,
} from '../../plane/src/api'
import { changed, grewFrom, InkGrid } from './ink-grid'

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
export type MakeShelf = (scale: number) => Shelf
interface Patch {
  left: number
  top: number
  right: number
  bottom: number
}
interface Tile {
  across: number
  down: number
  surface: Surface | null
  stale: boolean
  patches: Patch[]
  adds: InkStroke[]
  used: number
}
interface Level {
  scale: number
  line: number
  shelf: Shelf
  tiles: Map<number, Tile>
  spare: Surface[]
}
interface Spot {
  across: number
  down: number
}
const SPAN = 2 ** 21
const HALF = 2 ** 20
const keyOf = (across: number, down: number): number => (across + HALF) * SPAN + (down + HALF)
function sameOrder(was: ReadonlyMap<string, number>, now: ReadonlyMap<string, number>): boolean {
  let last = -1
  for (const kind of now.keys()) {
    const at = was.get(kind)
    if (at === undefined) continue
    if (at < last) return false
    last = at
  }
  return true
}
function samePalette(one: Palette, other: Palette | null): boolean {
  if (!other) return false
  if (one === other) return true
  const keys = Object.keys(one)
  return (
    keys.length === Object.keys(other).length &&
    keys.every((key) => Object.hasOwn(other, key) && one[key] === other[key])
  )
}
const grown = (box: Box, by: number): Box => ({
  x: box.x - by,
  y: box.y - by,
  width: box.width + 2 * by,
  height: box.height + 2 * by,
})
const WHOLE: Patch = { left: 0, top: 0, right: SIDE, bottom: SIDE }
const bounds = (patches: readonly Patch[]): Patch => ({
  left: patches.map((one) => one.left).reduce((low, one) => Math.min(low, one), Infinity),
  top: patches.map((one) => one.top).reduce((low, one) => Math.min(low, one), Infinity),
  right: patches.map((one) => one.right).reduce((high, one) => Math.max(high, one), -Infinity),
  bottom: patches.map((one) => one.bottom).reduce((high, one) => Math.max(high, one), -Infinity),
})
const NONE: ReadonlySet<string> = new Set()
const ACROSS = 4
const PIECES: readonly Patch[] = Array.from({ length: ACROSS * ACROSS }, (_, at) => {
  const left = Math.round(((at % ACROSS) * SIDE) / ACROSS)
  const top = Math.round((Math.floor(at / ACROSS) * SIDE) / ACROSS)
  return {
    left,
    top,
    right: Math.round((((at % ACROSS) + 1) * SIDE) / ACROSS),
    bottom: Math.round(((Math.floor(at / ACROSS) + 1) * SIDE) / ACROSS),
  }
})
export class InkTiles {
  readonly #make: MakeShelf
  #strokes: readonly InkStroke[] = []
  readonly #grid = new InkGrid()
  #unfiled: InkStroke[] = []
  #filed = 0
  #order = new Map<string, number>()
  #palette: Palette | null = null
  #picked = NONE
  #shown: Level | null = null
  #next: Level | null = null
  #repaints = 0
  constructor(make: MakeShelf) {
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
    if (!samePalette(palette, this.#palette)) {
      this.#palette = palette
      for (const one of this.#levels()) for (const tile of one.tiles.values()) tile.stale = true
    }
    if (strokes !== this.#strokes) this.#follow(strokes)
    if (picked !== this.#picked) this.#pick(picked)
    const wanted = wantedBy(view, level.scale)
    const pending = this.#fill(level, wanted, palette, budget)
    if (level === this.#next) this.#swap(level, wanted, view, palette)
    this.#letGo(level, wanted)
    return pending
  }
  remove() {
    for (const one of this.#levels()) this.#discard(one)
    this.#shown = null
    this.#next = null
  }
  #levels(): Level[] {
    return [this.#shown, this.#next].filter((one) => one !== null)
  }
  #at(scale: number, ratio: number): Level {
    if (this.#shown?.scale === scale) {
      if (this.#next) this.#discard(this.#next)
      this.#next = null
      return this.#shown
    }
    if (this.#next?.scale === scale) return this.#next
    if (this.#next) this.#discard(this.#next)
    const made: Level = {
      scale,
      line: (PICKED_LINE * ratio) / scale,
      shelf: this.#make(scale),
      tiles: new Map(),
      spare: [],
    }
    made.shelf.show(!this.#shown)
    if (this.#shown) this.#next = made
    else this.#shown = made
    return made
  }
  #swap(level: Level, wanted: readonly Spot[], view: View, palette: Palette) {
    const owed = ({ across, down }: Spot) => {
      const tile = level.tiles.get(keyOf(across, down))
      return !tile || tile.stale || tile.patches.length > 0
    }
    if (wanted.some(owed)) {
      if (this.#shown) this.#mend(this.#shown, wantedBy(view, this.#shown.scale), palette)
      return
    }
    if (this.#shown) this.#discard(this.#shown)
    level.shelf.show(true)
    this.#shown = level
    this.#next = null
  }
  #mend(level: Level, wanted: readonly Spot[], palette: Palette) {
    for (const spot of wanted) {
      const tile = level.tiles.get(keyOf(spot.across, spot.down))
      if (!tile?.patches.length) continue
      this.#repairAll(level, tile, palette)
    }
  }
  #discard(level: Level) {
    level.shelf.remove()
    level.tiles.clear()
    level.spare.length = 0
  }
  #plane(level: Level, tile: Spot, patch: Patch): Box {
    const scale = level.scale
    return grown(
      {
        x: (tile.across * TILE + patch.left - BLEED - 1) / scale,
        y: (tile.down * TILE + patch.top - BLEED - 1) / scale,
        width: (patch.right - patch.left + 2) / scale,
        height: (patch.bottom - patch.top + 2) / scale,
      },
      this.#picked.size ? level.line * PICKED_REACH : 0,
    )
  }
  #patch(level: Level, tile: Spot, box: Box): Patch | null {
    const scale = level.scale
    const x = tile.across * TILE - BLEED
    const y = tile.down * TILE - BLEED
    const left = Math.max(0, Math.floor(box.x * scale - x) - 1)
    const top = Math.max(0, Math.floor(box.y * scale - y) - 1)
    const right = Math.min(SIDE, Math.ceil((box.x + box.width) * scale - x) + 1)
    const bottom = Math.min(SIDE, Math.ceil((box.y + box.height) * scale - y) + 1)
    return right > left && bottom > top ? { left, top, right, bottom } : null
  }
  #touched(level: Level, box: Box, visit: (tile: Tile) => void) {
    const { scale, tiles } = level
    const spare = (BLEED + 1) / scale
    const left = Math.floor(((box.x - spare) * scale) / TILE)
    const right = Math.floor(((box.x + box.width + spare) * scale) / TILE)
    const top = Math.floor(((box.y - spare) * scale) / TILE)
    const bottom = Math.floor(((box.y + box.height + spare) * scale) / TILE)
    if ((right - left + 1) * (bottom - top + 1) > tiles.size) {
      for (const tile of tiles.values()) {
        const { across, down } = tile
        if (across >= left && across <= right && down >= top && down <= bottom) visit(tile)
      }
      return
    }
    for (let across = left; across <= right; across++) {
      for (let down = top; down <= bottom; down++) {
        const tile = tiles.get(keyOf(across, down))
        if (tile) visit(tile)
      }
    }
  }
  #mark(stroke: InkStroke, adds: boolean, ringed = this.#picked.has(stroke.id)) {
    for (const level of this.#levels()) {
      const box = ringed ? grown(strokeBox(stroke), level.line * PICKED_REACH) : strokeBox(stroke)
      this.#touched(level, box, (tile) => {
        const patch = this.#patch(level, tile, box)
        if (patch) tile.patches.push(patch)
        if (tile.patches.length > MOST_PATCHES) tile.patches = [bounds(tile.patches)]
        if (adds) tile.adds.push(stroke)
      })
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
    const was = this.#strokes
    this.#strokes = strokes
    const grew = grewFrom(was, strokes)
    let gone: InkStroke[] = []
    let added: InkStroke[]
    if (grew) {
      added = strokes.slice(was.length)
      for (const stroke of added) {
        const kind = inkKind(stroke)
        if (!this.#order.has(kind)) this.#order.set(kind, this.#order.size)
      }
    } else {
      const delta = changed(was, strokes)
      gone = delta.gone
      added = delta.added
      const order = firstSeen(strokes)
      if (!sameOrder(this.#order, order)) {
        for (const level of this.#levels()) for (const tile of level.tiles.values()) tile.stale = true
      }
      this.#order = order
    }
    for (const stroke of gone) {
      this.#grid.remove(stroke)
      this.#mark(stroke, false)
    }
    if (gone.length && this.#filed < this.#unfiled.length) {
      const left = new Set(gone)
      this.#unfiled = this.#unfiled.slice(this.#filed).filter((stroke) => !left.has(stroke))
      this.#filed = 0
    }
    for (const stroke of added) this.#unfiled.push(stroke)
    if (!this.#levels().some((level) => level.tiles.size)) return
    for (const stroke of added) this.#mark(stroke, true)
  }
  #file(): number {
    let spent = 0
    const queue = this.#unfiled
    while (this.#filed < queue.length && spent + FILE_WEIGHT <= FILLED_A_FRAME) {
      const stroke = queue[this.#filed++]
      if (stroke) this.#grid.add(stroke)
      spent += FILE_WEIGHT
    }
    if (this.#filed === queue.length) {
      this.#unfiled = []
      this.#filed = 0
    }
    return spent
  }
  #urgency(level: Level, spot: Spot): number {
    const tile = level.tiles.get(keyOf(spot.across, spot.down))
    if (!tile) return 1
    if (tile.patches.length) return 0
    return tile.stale ? 2 : 3
  }
  #fill(level: Level, wanted: readonly Spot[], palette: Palette, budget: number): boolean {
    const started = performance.now()
    let spent = this.#file()
    if (this.#unfiled.length) return true
    const late = () => performance.now() - started >= budget
    const ready = (strokes: readonly InkStroke[]) => {
      let unready = 0
      for (const stroke of strokes) {
        if (outlined(stroke)) continue
        if (spent + OUTLINE_WEIGHT <= FILLED_A_FRAME && (!spent || !late())) {
          pathOf(stroke)
          spent += OUTLINE_WEIGHT
        } else {
          unready++
        }
      }
      return unready === 0
    }
    const affords = (cost: number) => !spent || (spent + cost <= FILLED_A_FRAME && !late())
    const order = [...wanted].sort((one, other) => this.#urgency(level, one) - this.#urgency(level, other))
    for (const spot of order) {
      const tile = level.tiles.get(keyOf(spot.across, spot.down))
      if (tile?.patches.length) {
        while (tile.patches.length) {
          const [patch] = tile.patches
          const members = patch ? this.#grid.near(this.#plane(level, tile, patch)) : []
          if (!patch || !ready(members) || !affords(members.length)) break
          this.#repair(level, tile, patch, members, palette)
          tile.patches.shift()
          spent += members.length
        }
        if (!tile.patches.length) tile.adds = []
        continue
      }
      if (tile && !tile.stale) continue
      const members = this.#grid.near(this.#plane(level, spot, WHOLE))
      if (members.length > FILLED_A_FRAME / 2) {
        this.#piecemeal(level, spot, tile)
        continue
      }
      if (!ready(members) || !affords(members.length)) continue
      this.#paintTile(level, spot, tile, members, palette)
      spent += members.length
    }
    let left = false
    for (const spot of wanted) {
      const tile = level.tiles.get(keyOf(spot.across, spot.down))
      if (!tile) {
        left = true
        continue
      }
      if (tile.adds.length) this.#layOver(level, tile, palette)
      if (tile.stale || tile.patches.length) left = true
    }
    return left
  }
  #piecemeal(level: Level, spot: Spot, held: Tile | undefined) {
    const tile: Tile = held ?? {
      across: spot.across,
      down: spot.down,
      surface: null,
      stale: false,
      patches: [],
      adds: [],
      used: this.#repaints,
    }
    level.tiles.set(keyOf(spot.across, spot.down), tile)
    tile.stale = false
    tile.adds = []
    tile.patches = [...PIECES]
  }
  #paintTile(level: Level, spot: Spot, held: Tile | undefined, members: readonly InkStroke[], palette: Palette) {
    const tile: Tile = held ?? {
      across: spot.across,
      down: spot.down,
      surface: null,
      stale: false,
      patches: [],
      adds: [],
      used: this.#repaints,
    }
    level.tiles.set(keyOf(spot.across, spot.down), tile)
    tile.stale = false
    tile.patches = []
    tile.adds = []
    if (!members.length) {
      this.#release(level, tile)
      return
    }
    const had = tile.surface !== null
    const ctx = this.#surfaceOf(level, tile)
    if (!ctx) return
    if (had) wipe(ctx, SIDE, SIDE)
    this.#ink(ctx, level, tile, members, palette)
  }
  #ink(ctx: Paintable, level: Level, tile: Tile, members: readonly InkStroke[], palette: Palette) {
    const { scale } = level
    ctx.setTransform(scale, 0, 0, scale, BLEED - tile.across * TILE, BLEED - tile.down * TILE)
    outlinePicked(ctx, members, this.#picked, level.line, palette)
    fillInk(ctx, members, palette, this.#rank)
    plain(ctx)
  }
  #repairAll(
    level: Level,
    tile: Tile,
    palette: Palette,
    members = tile.patches.map((patch) => this.#grid.near(this.#plane(level, tile, patch))),
  ) {
    tile.patches.forEach((patch, at) => this.#repair(level, tile, patch, members[at] ?? [], palette))
    tile.patches = []
    tile.adds = []
  }
  #repair(level: Level, tile: Tile, patch: Patch, members: readonly InkStroke[], palette: Palette) {
    const ctx = this.#surfaceOf(level, tile)
    if (!ctx) return
    plain(ctx)
    ctx.clearRect(patch.left, patch.top, patch.right - patch.left, patch.bottom - patch.top)
    if (members.length) this.#within(ctx, [patch], () => this.#ink(ctx, level, tile, members, palette))
  }
  #surfaceOf(level: Level, tile: Tile): Paintable | null {
    if (tile.surface) return tile.surface.context
    const spare = level.spare.pop()
    if (spare) wipe(spare.context, SIDE, SIDE)
    tile.surface = spare ?? level.shelf.make()
    if (tile.surface) level.shelf.put(tile.surface, tile.across, tile.down)
    return tile.surface?.context ?? null
  }
  readonly #rank = (kind: string) => this.#order.get(kind) ?? this.#order.size
  #layOver(level: Level, tile: Tile, palette: Palette) {
    const adds = tile.adds
    tile.adds = []
    const ctx = this.#surfaceOf(level, tile)
    if (ctx) this.#within(ctx, tile.patches, () => this.#ink(ctx, level, tile, adds, palette))
  }
  #within(ctx: Paintable, patches: readonly Patch[], paint: () => void) {
    ctx.save()
    ctx.beginPath()
    for (const { left, top, right, bottom } of patches) ctx.rect(left, top, right - left, bottom - top)
    ctx.clip()
    paint()
    ctx.restore()
    plain(ctx)
  }
  #letGo(level: Level, wanted: readonly Spot[]) {
    for (const { across, down } of wanted) {
      const tile = level.tiles.get(keyOf(across, down))
      if (tile) tile.used = this.#repaints
    }
    const most = Math.max(16, wanted.length * KEPT)
    if (level.tiles.size <= most) return
    const oldest = [...level.tiles.entries()]
      .filter(([, tile]) => tile.used < this.#repaints)
      .sort(([, one], [, other]) => one.used - other.used)
    for (const [key, tile] of oldest.slice(0, level.tiles.size - most)) {
      this.#release(level, tile)
      level.tiles.delete(key)
    }
  }
  #release(level: Level, tile: Tile) {
    if (!tile.surface) return
    level.shelf.drop(tile.surface)
    if (level.spare.length < SPARE) level.spare.push(tile.surface)
    tile.surface = null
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
