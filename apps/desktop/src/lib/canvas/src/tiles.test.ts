import { beforeAll, describe, expect, test, vi } from 'vitest'
import {
  type Canvas,
  type CanvasNode,
  emptyCanvas,
  type InkStroke,
  readCanvas,
  writeCanvas,
} from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-stamp'
import { type Box, type Paintable, strokeBox } from '../../plane/src/api'

class CountingPath {
  static traced = 0
  moveTo() {
    CountingPath.traced += 1
  }
  quadraticCurveTo() {
    return undefined
  }
  closePath() {
    return undefined
  }
  addPath() {
    return undefined
  }
}
const filling = vi.hoisted(() => ({ strokes: [] as InkStroke[], sum: 0 }))
const strokesFilled = () => filling.sum
vi.mock('../../plane/src/api', async (original) => {
  const paint = await original<typeof import('../../plane/src/api')>()
  return {
    fillInk: (...args: Parameters<typeof paint.fillInk>) => {
      const [ctx, strokes, palette, order, shape] = args
      filling.strokes = [...strokes]
      filling.sum += filling.strokes.length
      paint.fillInk(ctx, filling.strokes, palette, order, shape)
    },
  }
})
beforeAll(() => {
  vi.stubGlobal('Path2D', CountingPath)
  vi.spyOn(performance, 'now').mockReturnValue(0)
})
const { BLEED, FILE_WEIGHT, FILLED_A_FRAME, InkTiles, OUTLINE_WEIGHT, SIDE, TILE, wantedBy } = await import('./tiles')
const { CanvasStore } = await import('./api')
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { BoxIndex, PICKED_REACH } = await import('../../plane/src/api')
interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}
type Mark =
  | { kind: 'clear'; rect: Rect }
  | { kind: 'fill'; rect: Rect; clip: Rect[]; strokes: InkStroke[]; scale: number; x: number; y: number }
function context() {
  const marks: Mark[] = []
  const colours: string[] = []
  const transform = { a: 1, e: 0, f: 0 }
  let outline: Rect[] = []
  let clip: Rect[] | null = null
  const self = {} as unknown as HTMLCanvasElement
  const all = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 }
  const rectOf = (left: number, top: number, wide: number, tall: number) => ({
    ...{ left, top },
    ...{ right: left + wide, bottom: top + tall },
  })
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    canvas: self,
    setTransform: (a: number, _b: number, _c: number, _d: number, e: number, f: number) => {
      Object.assign(transform, { a, e, f })
    },
    clearRect: (...of: Parameters<typeof rectOf>) => {
      marks.push({ kind: 'clear', rect: rectOf(...of) })
    },
    createPattern: () => null,
    save: () => undefined,
    restore: () => {
      clip = null
    },
    beginPath: () => {
      outline = []
    },
    rect: (...of: Parameters<typeof rectOf>) => {
      outline.push(rectOf(...of))
    },
    clip: () => {
      clip = outline
    },
    fill: () => {
      colours.push(ctx.fillStyle)
      if (!filling.strokes.length) return
      const { a: scale, e: x, f: y } = transform
      const { strokes } = filling
      marks.push({ kind: 'fill', rect: clip?.[0] ?? all, clip: clip ?? [all], strokes, scale, x, y })
      filling.strokes = []
    },
    stroke: () => undefined,
    drawImage: () => undefined,
  }
  return { ctx: ctx as unknown as Paintable, marks, colours, self }
}
type Surface = ReturnType<typeof context>
interface Shelved {
  scale: number
  shown: boolean
  gone: boolean
  made: Surface[]
  put: string[]
}
function surfaces() {
  const made: Surface[] = []
  const shelves: Shelved[] = []
  const make = (scale: number) => {
    const shelf: Shelved = { scale, shown: false, gone: false, made: [], put: [] }
    shelves.push(shelf)
    return {
      make: () => {
        const one = context()
        made.push(one)
        shelf.made.push(one)
        return { image: one.self, context: one.ctx }
      },
      put: (_surface: unknown, across: number, down: number) => {
        shelf.put.push(`${across},${down}`)
      },
      drop: () => undefined,
      show: (on: boolean) => {
        shelf.shown = on
      },
      remove: () => {
        shelf.gone = true
      },
    }
  }
  return { made, shelves, tiles: new InkTiles(make) }
}
type Reach = Rect & { id: string }
interface Look {
  where: readonly Rect[]
  ink: Reach[] | null
}
function reachOf(stroke: InkStroke, scale: number, x: number, y: number): Reach {
  const box = strokeBox(stroke)
  return {
    id: stroke.id,
    left: box.x * scale + x - 1,
    top: box.y * scale + y - 1,
    right: (box.x + box.width) * scale + x + 1,
    bottom: (box.y + box.height) * scale + y + 1,
  }
}
const lookOf = (mark: Mark): Look =>
  mark.kind === 'clear'
    ? { where: [mark.rect], ink: null }
    : { where: mark.clip, ink: mark.strokes.map((one) => reachOf(one, mark.scale, mark.x, mark.y)) }
const under = (ink: readonly Reach[], px: number, py: number): string[] =>
  ink
    .filter((one) => px + 0.5 >= one.left && px + 0.5 <= one.right && py + 0.5 >= one.top && py + 0.5 <= one.bottom)
    .map((one) => one.id)
const inside = (rect: Rect, px: number, py: number) =>
  px >= rect.left && px < rect.right && py >= rect.top && py < rect.bottom
function shown(looks: readonly Look[], px: number, py: number): string[] {
  const over = looks.filter((one) => one.where.some((rect) => inside(rect, px, py)))
  const wiped = over.map((one) => one.ink).lastIndexOf(null)
  return over
    .slice(wiped + 1)
    .flatMap((one) => under(one.ink ?? [], px, py))
    .sort()
}
function check(
  made: readonly Surface[],
  strokes: readonly InkStroke[],
  at: ReturnType<typeof view>,
  gone: readonly InkStroke[] = [],
) {
  const scale = at.camera.scale * at.ratio
  const held = new Map<string, Look[]>()
  for (const one of made) {
    let wiped = 0
    one.marks.forEach((mark, at) => {
      const { left, top, right, bottom } = mark.rect
      if (mark.kind === 'clear' && left <= 0 && top <= 0 && right >= SIDE && bottom >= SIDE) {
        wiped = at
      }
    })
    const since = one.marks.slice(wiped)
    const last = since.filter((mark) => mark.kind === 'fill').at(-1)
    if (last?.kind !== 'fill') continue
    held.set(`${(BLEED - last.x) / TILE},${(BLEED - last.y) / TILE}`, since.map(lookOf))
  }
  const middle = (one: Reach) =>
    [Math.floor((one.left + one.right) / 2), Math.floor((one.top + one.bottom) / 2)] as const
  for (const tile of expected(strokes, at).keys()) {
    const looks = held.get(tile)
    expect(looks, `tile ${tile} has no pixels`).toBeDefined()
    if (!looks) continue
    const [across = 0, down = 0] = tile.split(',').map(Number)
    const here = (one: InkStroke) => reachOf(one, scale, BLEED - across * TILE, BLEED - down * TILE)
    const near = strokes.map(here).filter((one) => one.left < SIDE && one.right > 0 && one.top < SIDE && one.bottom > 0)
    const samples: (readonly [number, number])[] = []
    for (let py = 0; py < SIDE; py += 16) for (let px = 0; px < SIDE; px += 16) samples.push([px, py])
    for (const one of [...near, ...gone.map(here)]) samples.push(middle(one))
    for (const [px, py] of samples) {
      if (px < 0 || py < 0 || px >= SIDE || py >= SIDE) continue
      expect(shown(looks, px, py), `tile ${tile} at ${px},${py}`).toEqual(under(near, px, py).sort())
    }
  }
}
const line = (id: string, count: number, at: (step: number) => { x: number; y: number }): InkStroke => ({
  ...{ id, tool: 'pen', color: 'ink', size: 3 },
  points: Array.from({ length: count }, (_, step) => ({
    ...at(step),
    ...{ pressure: 0.5, tiltX: 0, tiltY: 0, t: step * 10 },
  })),
})
const plane = (count: number, across = 100, spacing = 120): InkStroke[] =>
  Array.from({ length: count }, (_, one) =>
    line(`s${one}`, 6, (step) => ({
      x: (one % across) * spacing + step * 8,
      y: Math.floor(one / across) * spacing + step * 2,
    })),
  )
const drawn = (id: string, x: number, y: number, over: Partial<InkStroke> = {}): InkStroke => ({
  ...line(id, 4, (step) => ({ x: x + step * 10, y })),
  ...over,
})
const view = (x: number, y: number, scale = 1) => ({
  camera: { x, y, scale },
  width: 800,
  height: 600,
  ratio: 1,
})
const whole = view(6000, 6000, 0.05)
function settle(paint: () => boolean, most = 400): number[] {
  const each: number[] = []
  for (let frame = 0; frame < most; frame++) {
    const before = strokesFilled()
    const owed = paint()
    each.push(strokesFilled() - before)
    if (!owed) return each
  }
  throw new Error('the ink never finished arriving')
}
const sum = (list: Iterable<number>) => [...list].reduce((all, one) => all + one, 0)
const without = (strokes: readonly InkStroke[], ...ids: string[]) => strokes.filter((one) => !ids.includes(one.id))
function painted(strokes: readonly InkStroke[], at: ReturnType<typeof view>, palette: Record<string, string> = {}) {
  const { tiles, made, shelves } = surfaces()
  const paint = (now: readonly InkStroke[], to = at, colours = palette, picked?: Set<string>) =>
    settle(() => tiles.paint(now, to, colours, picked))
  return { tiles, made, shelves, paint, first: paint(strokes) }
}
function ticking(by: number, then: () => void) {
  let clock = 0
  const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += by))
  try {
    then()
  } finally {
    now.mockReturnValue(0)
  }
}
function expected(strokes: readonly InkStroke[], at: ReturnType<typeof view>): Map<string, number> {
  const scale = at.camera.scale * at.ratio
  const side = TILE / scale
  const spare = (BLEED + 1) / scale
  const seen = {
    x: at.camera.x - at.width / 2 / at.camera.scale,
    y: at.camera.y - at.height / 2 / at.camera.scale,
    width: at.width / at.camera.scale,
    height: at.height / at.camera.scale,
  }
  const meets = (one: Box, other: Box) =>
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  const out = new Map<string, number>()
  for (let across = Math.floor((seen.x * scale) / TILE); across * side < seen.x + seen.width; across++) {
    for (let down = Math.floor((seen.y * scale) / TILE); down * side < seen.y + seen.height; down++) {
      const box = {
        x: across * side - spare,
        y: down * side - spare,
        width: side + 2 * spare,
        height: side + 2 * spare,
      }
      const count = strokes.filter((one) => meets(strokeBox(one), box)).length
      if (count) out.set(`${across},${down}`, count)
    }
  }
  return out
}
describe('ink arriving', () => {
  test('fills a frame of budget at a time, and every tile is filled once, a crowded one a piece at a time', () => {
    const strokes = plane(10_000)
    const { tiles } = surfaces()
    const outlines: number[] = []
    const filings: number[] = []
    const filing = vi.spyOn(BoxIndex.prototype, 'file')
    const frames = settle(() => {
      const traced = CountingPath.traced
      filing.mockClear()
      const owed = tiles.paint(strokes, whole, {})
      outlines.push(CountingPath.traced - traced)
      filings.push(sum(filing.mock.results.map((one) => Number(one.value))))
      return owed
    })
    filing.mockRestore()
    expect(frames.length).toBeGreaterThan(1)
    frames.forEach((filled, at) => {
      const outlined = (outlines[at] ?? 0) * OUTLINE_WEIGHT
      expect(filled + outlined + (filings[at] ?? 0) * FILE_WEIGHT).toBeLessThanOrEqual(FILLED_A_FRAME)
    })
    expect(sum(filings)).toBe(strokes.length)
    expect(sum(outlines)).toBe(strokes.length)
    const once = sum(expected(strokes, whole).values())
    expect(sum(frames)).toBeGreaterThanOrEqual(once)
    expect(sum(frames)).toBeLessThanOrEqual(once * 1.5)
  })
  test('that fits in a frame arrives in one, and on a slow machine stops when the frame is spent', () => {
    const strokes = plane(200, 20)
    const at = view(1000, 1000)
    expect(painted(strokes, at).first).toHaveLength(1)
    ticking(4, () => {
      const { made, first } = painted(strokes, at)
      expect(first.length).toBeGreaterThan(1)
      check(made, strokes, at)
    })
  })
  test.each([4, 2, 1])('together is painted once, never over itself, at %i ms a look at the clock', (tick) => {
    const strokes = plane(200, 20)
    const at = view(1000, 600)
    const { tiles, made } = painted(strokes, at)
    const more = [...strokes, ...[0, 1, 2, 3, 4].map((one) => drawn(`new${one}`, 800 + one * 45, 600 + one * 30))]
    ticking(tick, () => {
      settle(() => tiles.paint(more, at, {}), 100)
      check(made, more, at)
    })
  })
})
describe('the stroke being written', () => {
  const long = line('wet', 40, (step) => ({ x: 700 + step * 12, y: 660 }))
  const upTo = (count: number): InkStroke => ({ ...long, points: long.points.slice(0, count) })
  const at = view(1000, 600)
  test.each(['pen', 'highlighter'] as const)(
    'of a %s shows at once, is the same when it lands, and costs what it crosses',
    (tool) => {
      const strokes = plane(400, 20)
      const { tiles, made } = painted(strokes, at)
      for (let count = 1; count <= 40; count++) {
        const before = strokesFilled()
        tiles.write({ ...upTo(count), tool })
        expect(strokesFilled() - before).toBeLessThan(12)
        if (count % 5 === 0) check(made, [...strokes, { ...upTo(count), tool }], at)
      }
      check(made, [...strokes, { ...long, tool }], at)
    },
  )
  test.each(['the lift', 'the paint'])(
    'lands where it is and nothing is painted again, when %s is heard first',
    (first) => {
      const strokes = plane(400, 20)
      const { tiles, made, paint } = painted(strokes, at)
      tiles.write(long)
      const marks = () => sum(made.map((one) => one.marks.length))
      const before = marks()
      const landed = [...strokes, { ...long }]
      if (first === 'the paint') paint(landed)
      tiles.lift(landed)
      paint(landed)
      expect(marks()).toBe(before)
      check(made, landed, at)
      paint(strokes)
      check(made, strokes, at, [long])
    },
  )
  test('that is broken off, or lands as another shape, leaves nothing behind', () => {
    const strokes = plane(400, 20)
    const { tiles, made, paint } = painted(strokes, at)
    tiles.write(long)
    tiles.lift(strokes)
    paint(strokes)
    check(made, strokes, at, [long])
    tiles.write(long)
    const shaped = [...strokes, drawn('shape', 700, 400)]
    tiles.lift(shaped)
    paint(shaped)
    check(made, shaped, at, [long])
    tiles.write(long)
    tiles.lift(strokes)
    paint(strokes)
    check(made, strokes, at, [long])
  })
  test('shows on plane without any ink, and beyond what was painted, where the ink around it comes after', () => {
    const { tiles, made } = painted([], at)
    tiles.write(long)
    check(made, [long], at)
    const strokes = plane(400, 20)
    const other = painted(strokes, view(5000, 5000))
    other.tiles.write(long)
    other.paint(strokes, at)
    check(other.made, [...strokes, long], at)
  })
  test('shows on the picture in sight and on the one being prepared while a zoom is still being painted', () => {
    const strokes = plane(3_000)
    const closer = view(6000, 6000, 0.08)
    const { tiles, shelves, paint } = painted(strokes, whole)
    tiles.paint(strokes, closer, {})
    const wide = line('wet', 40, (step) => ({ x: 5000 + step * 50, y: 6000 }))
    tiles.write(wide)
    check(shelves[0]?.made ?? [], [...strokes, wide], whole)
    paint(strokes, closer)
    check(shelves[1]?.made ?? [], [...strokes, wide], closer)
  })
})
describe('moving over a plane already painted', () => {
  test('back and forth fills nothing, nor do the same colours read off the theme again', () => {
    const strokes = plane(10_000)
    const { tiles, paint } = painted(strokes, view(3000, 3000), { ink: 'black' })
    paint(strokes, view(3300, 3100))
    const before = strokesFilled()
    for (let frame = 0; frame < 40; frame++) {
      const at = frame % 2 ? view(3000, 3000) : view(3300, 3100)
      expect(tiles.paint(strokes, at, { ink: 'black' })).toBe(false)
    }
    expect(strokesFilled() - before).toBe(0)
  })
  test('onto new plane fills only the tiles it uncovered', () => {
    const strokes = plane(10_000)
    const from = view(3000, 3000)
    const to = view(3600, 3000)
    const before = expected(strokes, from)
    const uncovered = sum([...expected(strokes, to)].filter(([tile]) => !before.has(tile)).map(([, count]) => count))
    expect(uncovered).toBeGreaterThan(0)
    expect(sum(painted(strokes, from).paint(strokes, to))).toBe(uncovered)
  })
  test('puts each tile with ink in its place on the grid once, and gives a tile without any no pixels', () => {
    for (const [strokes, at] of [
      [plane(400, 20), view(1000.3, 1000.7)],
      [plane(4, 2, 2000), view(1000, 1000, 0.25)],
    ] as const) {
      const { shelves, made, paint } = painted(strokes, at)
      paint(strokes)
      const tiles = [...expected(strokes, at).keys()].sort()
      expect(shelves).toHaveLength(1)
      expect(shelves[0]?.shown).toBe(true)
      expect(shelves[0]?.put.sort()).toEqual(tiles)
      expect(made).toHaveLength(tiles.length)
    }
  })
  test('tells where its ink stands: every tile it keeps, and of a crowded one the pieces already painted', () => {
    const covered = (boxes: readonly Box[]) => sum(boxes.map((box) => box.width * box.height)) / TILE ** 2
    const strokes = plane(10_000)
    const { tiles, paint } = painted(strokes, view(3000, 3000))
    const first = tiles.drawn()
    expect(covered(first)).toBe(wantedBy(view(3000, 3000), 1).length)
    paint(strokes, view(3600, 3000))
    for (const box of first) expect(tiles.drawn()).toContainEqual(box)
    const stood = tiles.drawn()
    paint([...strokes, drawn('new', 3600, 3000)], view(3600, 3000))
    expect(tiles.drawn()).toBe(stood)
    const crowded = surfaces().tiles
    const crowd = plane(1500, 40, 12)
    const seen: number[] = []
    const frame = () => {
      const owed = crowded.paint(crowd, view(256, 256), {})
      seen.push(covered(crowded.drawn()))
      return owed
    }
    settle(frame)
    expect(seen.some((one) => one % 1 > 0)).toBe(true)
    expect(seen).toEqual([...seen].sort((one, other) => one - other))
    expect(seen.at(-1)).toBe(wantedBy(view(256, 256), 1).length)
  })
  test('keeps a couple of screens of tiles however far it goes', () => {
    const strokes = plane(10_000)
    const { made, paint } = painted(strokes, view(400, 3000))
    for (let step = 1; step < 30; step++) paint(strokes, view(400 + step * 400, 3000))
    expect(made.length).toBeLessThanOrEqual(expected(strokes, view(3000, 3000)).size * 3 + 64)
  })
})
describe('writing on a plane already painted', () => {
  test('a stroke drawn on a plane seen whole fills the strokes around it, not its tiles', () => {
    const strokes = plane(3_000)
    const { made, paint } = painted(strokes, whole)
    const grown = [...strokes, drawn('new', TILE / 0.05 - 20, 3000)]
    const filled = paint(grown)
    expect(filled).toHaveLength(1)
    expect(sum(filled)).toBeGreaterThan(0)
    expect(sum(filled)).toBeLessThan(40)
    check(made, grown, whole)
  })
  test('a highlighter drawn over the ink is repaired with it, so each tile is one fill of both', () => {
    const strokes = plane(2_000)
    const at = view(2000, 1000, 0.25)
    const { made, paint } = painted(strokes, at)
    const grown = [...strokes, drawn('mark', 1000, 500, { tool: 'highlighter', size: 18 })]
    paint(grown)
    check(made, grown, at)
  })
  test('a rub across a plane seen whole costs the strokes it crosses, move by move, and leaves the others', () => {
    const strokes = plane(3_000)
    const { tiles, made, paint } = painted(strokes, whole)
    let now: readonly InkStroke[] = strokes
    for (let move = 0; move < 60; move++) {
      now = without(now, `s${1500 + move}`)
      const before = strokesFilled()
      tiles.paint(now, whole, {})
      expect(strokesFilled() - before).toBeLessThan(40)
    }
    paint(now)
    check(made, now, whole, strokes.slice(1500, 1560))
  })
  test('strokes rubbed out far apart in the stack weigh only themselves, not the stack between', () => {
    const strokes = plane(3_000)
    const { tiles, made, paint } = painted(strokes, whole)
    const left = without(strokes, 's3', 's1500', 's2996')
    const add = Object.getOwnPropertyDescriptor(Set.prototype, 'add')?.value as (
      this: Set<unknown>,
      value: unknown,
    ) => Set<unknown>
    let held = 0
    Set.prototype.add = function (this: Set<unknown>, value: unknown) {
      held += 1
      return add.call(this, value)
    }
    try {
      tiles.paint(left, whole, {})
    } finally {
      Set.prototype.add = add
    }
    expect(held).toBeLessThan(200)
    paint(left)
    const gone = strokes.filter((one) => !left.includes(one))
    check(made, left, whole, gone)
  })
  test('a lasso that moves many strokes repairs where they were and where they went', () => {
    const strokes = plane(3_000)
    const at = view(3000, 1500, 0.25)
    const { made, paint } = painted(strokes, at)
    const moved = strokes.map((one, index) => {
      if (index < 1000 || index >= 1400) return one
      return { ...one, points: one.points.map((point) => ({ ...point, x: point.x + 700, y: point.y + 300 })) }
    })
    for (const filled of paint(moved)) expect(filled).toBeLessThanOrEqual(FILLED_A_FRAME)
    check(made, moved, at, strokes.slice(1000, 1400))
  })
  test('a picked stroke clears as far as its ring reaches, let go or taken away, and an unpicked one its own box', () => {
    const one = drawn('one', 200, 200)
    const other = drawn('other', 600, 200)
    const at = view(400, 300, 2)
    const ringed = strokeBox(one).width * at.camera.scale + 2 * 1.5 * PICKED_REACH
    const widest = (picked: boolean, then: InkStroke[]) => {
      const { made, paint } = painted([one, other], at)
      if (picked) paint([one, other], at, {}, new Set(['one']))
      for (const surface of made) surface.marks.length = 0
      paint(then)
      const cleared = made.flatMap((surface) => surface.marks).filter((mark) => mark.kind === 'clear')
      return Math.max(...cleared.map((mark) => mark.rect.right - mark.rect.left))
    }
    expect(widest(true, [one, other])).toBeGreaterThanOrEqual(ringed)
    expect(widest(true, [other])).toBeGreaterThanOrEqual(ringed)
    expect(widest(false, [other])).toBeLessThan(ringed)
  })
  test('the kinds are painted in the order the plane first has them, in every tile', () => {
    const yellow = { tool: 'highlighter', color: 'yellow' } as const
    const strokes = [
      drawn('mark', 10, 10, yellow),
      drawn('word', 12, 12),
      drawn('later word', 800, 10),
      drawn('later mark', 802, 12, yellow),
    ]
    const { made } = painted(strokes, view(400, 100), { yellow: 'Y', ink: 'I' })
    expect(made.map((one) => one.colours.join(''))).toEqual(['YI', 'YI'])
  })
})
describe('a zoom and a theme', () => {
  const closer = view(6000, 6000, 0.08)
  test('a new scale is painted a frame at a time out of sight, and shown in place of the old once it covers the view', () => {
    const strokes = plane(3_000)
    const { tiles, shelves, paint } = painted(strokes, whole)
    const before = strokesFilled()
    expect(tiles.paint(strokes, closer, {})).toBe(true)
    expect(strokesFilled() - before).toBeLessThanOrEqual(FILLED_A_FRAME)
    const [old, next] = shelves
    expect(old).toMatchObject({ shown: true, gone: false })
    expect(next?.shown).toBe(false)
    expect(tiles.scale).toBeCloseTo(0.05)
    for (const filled of paint(strokes, closer)) expect(filled).toBeLessThanOrEqual(FILLED_A_FRAME)
    expect(old?.gone).toBe(true)
    expect(next?.shown).toBe(true)
    expect(tiles.scale).toBeCloseTo(0.08)
    check(next?.made ?? [], strokes, closer)
  })
  test('ink written while a zoom is still being painted shows on the picture in sight', () => {
    const strokes = plane(3_000)
    const { tiles, shelves } = painted(strokes, whole)
    tiles.paint(strokes, closer, {})
    const grown = [...strokes, drawn('new', 6000, 6000)]
    tiles.paint(grown, closer, {})
    const shown = shelves.find((one) => one.shown && !one.gone)
    check(shown?.made ?? [], grown, shown?.scale === 0.05 ? whole : closer)
  })
  test('a new theme takes the old colours off the screen at once and paints every tile again', () => {
    const strokes = plane(10_000)
    const at = view(3000, 3000)
    const { tiles, shelves, paint } = painted(strokes, at)
    tiles.paint(strokes, at, { ink: 'white' })
    expect(shelves.map(({ gone, shown }) => gone || shown)).toEqual([true, true])
    expect(shelves[0]?.gone).toBe(true)
    paint(strokes, at, { ink: 'white' })
    check(shelves[1]?.made ?? [], strokes, at)
  })
})
describe('what is kept beside the canvas may be dropped at any step', () => {
  const at = view(400, 300)
  type Ink = readonly InkStroke[]
  function walked(seed: number, forgets: boolean): string[] {
    let turn = seed
    const random = (below: number) => (turn = (turn * 16807) % 2147483647) % below
    vi.setSystemTime(1_000_000)
    const about = { kind: 'canvas', path: '/space/Walk.canvas', name: 'Walk.canvas', dirty: false } as const
    const note = new NoteDoc({ ...about, text: writeCanvas(emptyCanvas()) }, () => undefined)
    const store = new CanvasStore(new Tab(note, 'left'))
    let beside: InstanceType<typeof CanvasStore> | null = null
    let paint = painted([], at)
    const every = new Map<string, InkStroke>()
    const rewrite = (change: (canvas: Canvas) => Canvas, times: boolean) => {
      const was = readCanvas(note.text)
      const now = change(was)
      note.replace(writeCanvas(times ? stamped(was, now, Date.now()) : now))
    }
    const inked = (change: (ink: Ink) => Ink) => (canvas: Canvas) => ({ ...canvas, ink: [...change(canvas.ink)] })
    const moved = (one: InkStroke, by: number) => ({ ...one, points: one.points.map((p) => ({ ...p, x: p.x + by })) })
    const trail: string[] = []
    for (let step = 0; step < 120; step++) {
      vi.setSystemTime(1_000_000 + step * 20)
      const [x, y, any] = [random(700), random(500), random(1000)]
      const card: CanvasNode = { id: `c${step}`, type: 'text', x, y, width: 200, height: 60, text: `card ${step}` }
      const line = (ink: Ink) => [...ink, drawn(`${step}`, x, y)]
      const rub = (ink: Ink) => ink.filter((_, one) => one !== any % ink.length)
      const drag = (ink: Ink) => ink.map((one, place) => (place % 3 === any % 3 ? moved(one, 40) : one))
      const cards = (change: (one: CanvasNode) => CanvasNode) => (canvas: Canvas) => ({
        ...canvas,
        nodes: canvas.nodes.map((one, place) => (place === any % canvas.nodes.length ? change(one) : one)),
      })
      const lay = (canvas: Canvas) => ({ ...canvas, nodes: [...canvas.nodes, card] })
      const steps: (() => unknown)[] = [
        () => (beside ?? store).edit(inked(line)),
        () => store.edit(inked(line)),
        () => store.edit(inked(rub), 'rub'),
        () => store.edit(inked(drag), 'drag'),
        () => store.edit(lay),
        () => store.edit(cards((one) => ({ ...one, x: one.x + 10 }))),
        () =>
          store.edit(
            cards((one) => (one.type === 'text' ? { ...one, text: `${one.text}.` } : one)),
            'words',
          ),
        () => store.plane.relinked(cards((one) => ({ ...one, y: one.y + 5 }))),
        () => store.plane.takeBack(any % 2 ? 'rub' : 'drag'),
        () => store.undo(),
        () => (beside ?? store).undo(),
        () => store.redo(),
        () => store.part(),
        () => rewrite(inked(line), true),
        () => rewrite(inked(rub), true),
        () =>
          rewrite(
            cards((one) => ({ ...one, x: one.x - 10 })),
            false,
          ),
        () => {
          beside?.part()
          beside?.gone()
          beside = beside ? null : new CanvasStore(new Tab(note, 'right'))
        },
      ]
      steps[random(steps.length)]?.()
      store.plane.follow()
      const forgotten = random(2) === 1
      if (forgets && forgotten) {
        store.plane.arrived(structuredClone(store.canvas))
        paint = painted([], at)
      }
      const { ink } = store.canvas
      for (const one of ink) every.set(one.id, one)
      paint.paint(ink)
      const gone = [...every.values()].filter((one) => !ink.includes(one))
      if (ink.length) check(paint.made, ink, at, gone)
      trail.push(JSON.stringify([step, writeCanvas(store.canvas), note.text, store.plane.canUndo, store.plane.canRedo]))
    }
    store.part()
    store.gone()
    return [...trail, note.text]
  }
  test.each([3, 7, 11, 19])('and the plane, the file and what is painted are the same, walk %i', (seed) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const kept = walked(seed, false)
      expect(new Set(kept).size).toBeGreaterThan(60)
      expect(walked(seed, true)).toEqual(kept)
    } finally {
      vi.useRealTimers()
    }
  })
})
