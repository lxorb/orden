import { beforeAll, describe, expect, test, vi } from 'vitest'
import type { InkStroke } from '@orden/markdown/canvas'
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
const filling = vi.hoisted(() => ({ strokes: [] as InkStroke[] }))
vi.mock('../../plane/src/api', async (original) => {
  const paint = await original<typeof import('../../plane/src/api')>()
  return {
    ...paint,
    fillInk: (...args: Parameters<typeof paint.fillInk>) => {
      const [ctx, strokes, palette, rank] = args
      filling.strokes = [...strokes]
      paint.fillInk(ctx, filling.strokes, palette, rank)
    },
  }
})
beforeAll(() => {
  vi.stubGlobal('Path2D', CountingPath)
  vi.spyOn(performance, 'now').mockReturnValue(0)
})
const { BLEED, FILE_WEIGHT, FILLED_A_FRAME, InkTiles, OUTLINE_WEIGHT, SIDE, TILE } = await import('./tiles')
const { InkGrid } = await import('./ink-grid')
const { PICKED_REACH, strokesFilled } = await import('../../plane/src/api')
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
  const copies: { image: unknown; x: number; y: number; scale: number }[] = []
  const transform = { a: 1, e: 0, f: 0 }
  let outline: Rect[] = []
  let clip: Rect[] | null = null
  const self = {} as unknown as HTMLCanvasElement
  const all = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 }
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
    clearRect: (x: number, y: number, wide: number, tall: number) => {
      marks.push({ kind: 'clear', rect: { left: x, top: y, right: x + wide, bottom: y + tall } })
    },
    createPattern: () => null,
    save: () => undefined,
    restore: () => {
      clip = null
    },
    beginPath: () => {
      outline = []
    },
    rect: (x: number, y: number, wide: number, tall: number) => {
      outline.push({ left: x, top: y, right: x + wide, bottom: y + tall })
    },
    clip: () => {
      clip = outline
    },
    fill: () => {
      colours.push(ctx.fillStyle)
      if (!filling.strokes.length) return
      marks.push({
        kind: 'fill',
        rect: clip?.[0] ?? all,
        clip: clip ?? [all],
        strokes: filling.strokes,
        scale: transform.a,
        x: transform.e,
        y: transform.f,
      })
      filling.strokes = []
    },
    stroke: () => undefined,
    drawImage: (image: unknown, x: number, y: number) => {
      copies.push({ image, x, y, scale: transform.a })
    },
  }
  return { ctx: ctx as unknown as Paintable, marks, colours, copies, self }
}
interface Shelved {
  scale: number
  shown: boolean
  gone: boolean
  made: ReturnType<typeof context>[]
  put: { across: number; down: number }[]
}
function surfaces() {
  const made: ReturnType<typeof context>[] = []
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
        shelf.put.push({ across, down })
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
  return { made, make, shelves }
}
function reaches(stroke: InkStroke, px: number, py: number, scale: number, x: number, y: number) {
  const box = strokeBox(stroke)
  const middle = { x: px + 0.5, y: py + 0.5 }
  return (
    middle.x >= box.x * scale + x - 1 &&
    middle.x <= (box.x + box.width) * scale + x + 1 &&
    middle.y >= box.y * scale + y - 1 &&
    middle.y <= (box.y + box.height) * scale + y + 1
  )
}
const inside = (rect: Rect, px: number, py: number) =>
  px >= rect.left && px < rect.right && py >= rect.top && py < rect.bottom
function shown(marks: readonly Mark[], px: number, py: number): string[] {
  const out: string[] = []
  for (let at = marks.length - 1; at >= 0; at--) {
    const mark = marks[at]
    if (!mark || !(mark.kind === 'clear' ? [mark.rect] : mark.clip).some((rect) => inside(rect, px, py))) continue
    if (mark.kind === 'clear') break
    for (const stroke of mark.strokes) {
      if (reaches(stroke, px, py, mark.scale, mark.x, mark.y)) out.push(stroke.id)
    }
  }
  return out.sort()
}
function check(
  made: ReturnType<typeof surfaces>['made'],
  strokes: readonly InkStroke[],
  at: ReturnType<typeof view>,
  gone: readonly InkStroke[] = [],
) {
  const scale = at.camera.scale * at.ratio
  const held = new Map<string, Mark[]>()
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
    held.set(`${(BLEED - last.x) / TILE},${(BLEED - last.y) / TILE}`, since)
  }
  const middle = (stroke: InkStroke, across: number, down: number) => {
    const box = strokeBox(stroke)
    return [
      Math.floor((box.x + box.width / 2) * scale - across * TILE + BLEED),
      Math.floor((box.y + box.height / 2) * scale - down * TILE + BLEED),
    ] as const
  }
  for (const tile of expected(strokes, at).keys()) {
    const marks = held.get(tile)
    expect(marks, `tile ${tile} has no pixels`).toBeDefined()
    if (!marks) continue
    const [across = 0, down = 0] = tile.split(',').map(Number)
    const x = BLEED - across * TILE
    const y = BLEED - down * TILE
    const near = strokes.filter((one) => reachesTile(one, scale, x, y))
    const samples: (readonly [number, number])[] = []
    for (let py = 0; py < SIDE; py += 16) for (let px = 0; px < SIDE; px += 16) samples.push([px, py])
    for (const one of [...near, ...gone]) samples.push(middle(one, across, down))
    for (const [px, py] of samples) {
      if (px < 0 || py < 0 || px >= SIDE || py >= SIDE) continue
      const truth = near
        .filter((one) => reaches(one, px, py, scale, x, y))
        .map((one) => one.id)
        .sort()
      expect(shown(marks, px, py), `tile ${tile} at ${px},${py}`).toEqual(truth)
    }
  }
}
function reachesTile(stroke: InkStroke, scale: number, x: number, y: number) {
  const box = strokeBox(stroke)
  return (
    box.x * scale + x - 1 < SIDE &&
    (box.x + box.width) * scale + x + 1 > 0 &&
    box.y * scale + y - 1 < SIDE &&
    (box.y + box.height) * scale + y + 1 > 0
  )
}
function plane(count: number, across = 100, spacing = 120): InkStroke[] {
  const strokes: InkStroke[] = []
  for (let one = 0; one < count; one++) {
    const x = (one % across) * spacing
    const y = Math.floor(one / across) * spacing
    const points = []
    for (let step = 0; step < 6; step++) {
      points.push({
        x: x + step * 8,
        y: y + step * 2,
        pressure: 0.5,
        tiltX: 0,
        tiltY: 0,
        t: step * 10,
      })
    }
    strokes.push({ id: `s${one}`, tool: 'pen', color: 'ink', size: 3, points })
  }
  return strokes
}
const drawn = (id: string, x: number, y: number, tool: InkStroke['tool'] = 'pen'): InkStroke => ({
  id,
  tool,
  color: 'ink',
  size: 3,
  points: [0, 1, 2, 3].map((step) => ({
    x: x + step * 10,
    y,
    pressure: 0.5,
    tiltX: 0,
    tiltY: 0,
    t: step * 10,
  })),
})
const view = (x: number, y: number, scale = 1) => ({
  camera: { x, y, scale },
  width: 800,
  height: 600,
  ratio: 1,
})
const whole = view(6000, 6000, 0.05)
const palette = {}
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
const sum = (list: readonly number[]) => list.reduce((all, one) => all + one, 0)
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
describe('a plane seen whole, arriving', () => {
  test('fills a frame of budget at a time, and every tile is filled once, a crowded one a piece at a time', () => {
    const strokes = plane(10_000)
    const tiles = new InkTiles(surfaces().make)
    const frames: number[] = []
    const outlines: number[] = []
    const filings: number[] = []
    const filing = vi.spyOn(InkGrid.prototype, 'add')
    for (let owed = true; owed;) {
      const filled = strokesFilled()
      const traced = CountingPath.traced
      const filed = filing.mock.calls.length
      owed = tiles.paint(strokes, whole, palette)
      frames.push(strokesFilled() - filled)
      outlines.push(CountingPath.traced - traced)
      filings.push(filing.mock.calls.length - filed)
      if (frames.length > 400) throw new Error('the ink never finished arriving')
    }
    filing.mockRestore()
    expect(frames.length).toBeGreaterThan(1)
    frames.forEach((filled, at) => {
      const outlined = (outlines[at] ?? 0) * OUTLINE_WEIGHT
      expect(filled + outlined + (filings[at] ?? 0) * FILE_WEIGHT).toBeLessThanOrEqual(FILLED_A_FRAME)
    })
    expect(sum(filings)).toBe(strokes.length)
    expect(sum(outlines)).toBe(strokes.length)
    const once = sum([...expected(strokes, whole).values()])
    expect(sum(frames)).toBeGreaterThanOrEqual(once)
    expect(sum(frames)).toBeLessThanOrEqual(once * 1.5)
  })
  test('every tile of a plane seen whole shows what is on it, and nothing else', () => {
    const strokes = plane(3_000)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    settle(() => tiles.paint(strokes, whole, palette))
    check(made, strokes, whole)
  })
  test('a plane that fits in a frame arrives in one', () => {
    const strokes = plane(200, 20)
    const tiles = new InkTiles(surfaces().make)
    expect(settle(() => tiles.paint(strokes, view(1000, 1000), palette))).toHaveLength(1)
  })
  test('a machine too slow for a frame of budget stops filling when the frame is spent, and the rest follow', () => {
    const strokes = plane(200, 20)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    const at = view(1000, 1000)
    let clock = 0
    const ticking = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 4))
    try {
      expect(settle(() => tiles.paint(strokes, at, palette)).length).toBeGreaterThan(1)
    } finally {
      ticking.mockReturnValue(0)
    }
    check(made, strokes, at)
  })
})
describe('strokes that arrive together on a machine too slow for all of them', () => {
  test.each([4, 2, 1])('are each painted once, never over themselves, at %i ms a look at the clock', (tick) => {
    const strokes = plane(200, 20)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    const at = view(1000, 600)
    settle(() => tiles.paint(strokes, at, palette))
    let clock = 0
    const ticking = vi.spyOn(performance, 'now').mockImplementation(() => (clock += tick))
    try {
      const more = [...strokes, ...[0, 1, 2, 3, 4].map((one) => drawn(`new${one}`, 800 + one * 45, 600 + one * 30))]
      let owed = true
      for (let frame = 0; owed && frame < 100; frame++) {
        owed = tiles.paint(more, at, palette)
        check(made, more, at)
      }
      expect(owed).toBe(false)
    } finally {
      ticking.mockReturnValue(0)
    }
  })
})
describe('moving over a plane already painted', () => {
  test('a pan back and forth over painted plane fills nothing', () => {
    const strokes = plane(10_000)
    const tiles = new InkTiles(surfaces().make)
    settle(() => tiles.paint(strokes, view(3000, 3000), palette))
    settle(() => tiles.paint(strokes, view(3300, 3100), palette))
    const before = strokesFilled()
    for (let frame = 0; frame < 40; frame++) {
      const at = frame % 2 ? view(3000, 3000) : view(3300, 3100)
      expect(tiles.paint(strokes, at, palette)).toBe(false)
    }
    expect(strokesFilled() - before).toBe(0)
  })
  test('a pan onto new plane fills only the tiles it uncovered', () => {
    const strokes = plane(10_000)
    const tiles = new InkTiles(surfaces().make)
    const from = view(3000, 3000)
    const to = view(3600, 3000)
    settle(() => tiles.paint(strokes, from, palette))
    const filled = sum(settle(() => tiles.paint(strokes, to, palette)))
    const before = expected(strokes, from)
    const uncovered = sum([...expected(strokes, to)].filter(([tile]) => !before.has(tile)).map(([, count]) => count))
    expect(filled).toBeGreaterThan(0)
    expect(filled).toBe(uncovered)
  })
  test('puts each tile with ink in its place on the grid once, and shows it', () => {
    const strokes = plane(400, 20)
    const { make, shelves } = surfaces()
    const tiles = new InkTiles(make)
    const at = view(1000.3, 1000.7)
    settle(() => tiles.paint(strokes, at, palette))
    tiles.paint(strokes, at, palette)
    const [shelf] = shelves
    expect(shelves).toHaveLength(1)
    expect(shelf?.shown).toBe(true)
    expect(shelf?.put.map(({ across, down }) => `${across},${down}`).sort()).toEqual(
      [...expected(strokes, at).keys()].sort(),
    )
  })
  test('the same colours read off the theme again paint nothing again', () => {
    const strokes = plane(10_000)
    const tiles = new InkTiles(surfaces().make)
    const at = view(3000, 3000)
    settle(() => tiles.paint(strokes, at, { ink: 'black', yellow: 'gold' }))
    const before = strokesFilled()
    for (let move = 0; move < 20; move++) {
      expect(tiles.paint(strokes, at, { ink: 'black', yellow: 'gold' })).toBe(false)
    }
    expect(strokesFilled() - before).toBe(0)
  })
})
describe('writing on a plane already painted', () => {
  test('a stroke drawn on a plane seen whole fills the strokes around it, not its tiles', () => {
    const strokes = plane(3_000)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    settle(() => tiles.paint(strokes, whole, palette))
    const grown = [...strokes, drawn('new', TILE / 0.05 - 20, 3000)]
    const before = strokesFilled()
    expect(tiles.paint(grown, whole, palette)).toBe(false)
    expect(strokesFilled() - before).toBeGreaterThan(0)
    expect(strokesFilled() - before).toBeLessThan(40)
    check(made, grown, whole)
  })
  test('a highlighter drawn over the ink is repaired with it, so each tile is one fill of both', () => {
    const strokes = plane(2_000)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    const at = view(2000, 1000, 0.25)
    settle(() => tiles.paint(strokes, at, palette))
    const mark = { ...drawn('mark', 1000, 500, 'highlighter'), size: 18 }
    const grown = [...strokes, mark]
    settle(() => tiles.paint(grown, at, palette))
    check(made, grown, at)
  })
  test('a stroke rubbed out on a plane seen whole leaves every other stroke where it was', () => {
    const strokes = plane(3_000)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    settle(() => tiles.paint(strokes, whole, palette))
    const gone = strokes.filter((one) => one.id === 's1543')
    const left = strokes.filter((one) => one.id !== 's1543')
    const before = strokesFilled()
    expect(tiles.paint(left, whole, palette)).toBe(false)
    expect(strokesFilled() - before).toBeLessThan(40)
    check(made, left, whole, gone)
  })
  test('a rub across a plane seen whole costs the strokes it crosses, move by move', () => {
    const strokes = plane(3_000)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    settle(() => tiles.paint(strokes, whole, palette))
    let now = strokes
    const each: number[] = []
    for (let move = 0; move < 60; move++) {
      const row = now.filter((one) => one.id !== `s${1500 + move}`)
      const before = strokesFilled()
      tiles.paint(row, whole, palette)
      each.push(strokesFilled() - before)
      now = row
    }
    for (const filled of each) expect(filled).toBeLessThan(40)
    settle(() => tiles.paint(now, whole, palette))
    check(made, now, whole, strokes.slice(1500, 1560))
  })
  test('strokes rubbed out far apart in the stack weigh only themselves, not the stack between', () => {
    const strokes = plane(3_000)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    settle(() => tiles.paint(strokes, whole, palette))
    const cut = new Set(['s3', 's1500', 's2996'])
    const left = strokes.filter((one) => !cut.has(one.id))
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
      tiles.paint(left, whole, palette)
    } finally {
      Set.prototype.add = add
    }
    expect(held).toBeLessThan(200)
    settle(() => tiles.paint(left, whole, palette))
    check(
      made,
      left,
      whole,
      strokes.filter((one) => cut.has(one.id)),
    )
  })
  test('a lasso that moves many strokes repairs where they were and where they went', () => {
    const strokes = plane(3_000)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    const at = view(3000, 1500, 0.25)
    settle(() => tiles.paint(strokes, at, palette))
    const picked = new Set(strokes.slice(1000, 1400).map((one) => one.id))
    const moved = strokes.map((one) =>
      picked.has(one.id)
        ? {
            ...one,
            points: one.points.map((point) => ({ ...point, x: point.x + 700, y: point.y + 300 })),
          }
        : one,
    )
    const frames = settle(() => tiles.paint(moved, at, palette))
    for (const filled of frames) expect(filled).toBeLessThanOrEqual(FILLED_A_FRAME)
    check(
      made,
      moved,
      at,
      strokes.filter((one) => picked.has(one.id)),
    )
  })
  test('picking a stroke and letting it go clears as far as its ring reaches, past its own box', () => {
    const one = drawn('one', 200, 200)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    const at = view(300, 300, 2)
    settle(() => tiles.paint([one], at, palette))
    settle(() => tiles.paint([one], at, palette, new Set(['one'])))
    settle(() => tiles.paint([one], at, palette))
    const box = strokeBox(one)
    const scale = at.camera.scale * at.ratio
    const reach = 1.5 * PICKED_REACH
    const cleared = made.flatMap((surface) => surface.marks).filter((mark) => mark.kind === 'clear')
    const widest = Math.max(...cleared.map((mark) => mark.rect.right - mark.rect.left))
    expect(widest).toBeGreaterThanOrEqual(box.width * scale + 2 * reach)
  })
  test('a picked stroke taken away clears its ring with it, and an unpicked one only its own box', () => {
    const one = drawn('one', 200, 200)
    const other = drawn('other', 600, 200)
    const at = view(400, 300, 2)
    const scale = at.camera.scale * at.ratio
    const widest = (made: ReturnType<typeof surfaces>['made']) =>
      Math.max(
        ...made
          .flatMap((surface) => surface.marks)
          .filter((mark) => mark.kind === 'clear')
          .map((mark) => mark.rect.right - mark.rect.left),
      )
    const picked = surfaces()
    const ringed = new InkTiles(picked.make)
    settle(() => ringed.paint([one, other], at, palette, new Set(['one'])))
    settle(() => ringed.paint([other], at, palette, new Set(['one'])))
    expect(widest(picked.made)).toBeGreaterThanOrEqual(strokeBox(one).width * scale + 2 * 1.5 * PICKED_REACH)
    const plain = surfaces()
    const bare = new InkTiles(plain.make)
    settle(() => bare.paint([one, other], at, palette))
    settle(() => bare.paint([other], at, palette))
    expect(widest(plain.made)).toBeLessThan(strokeBox(one).width * scale + 2 * 1.5 * PICKED_REACH)
  })
  test('the kinds are painted in the order the plane first has them, in every tile', () => {
    const strokes = [
      drawn('mark', 10, 10, 'highlighter'),
      drawn('word', 12, 12),
      drawn('later word', 800, 10),
      drawn('later mark', 802, 12, 'highlighter'),
    ].map((one) => (one.tool === 'highlighter' ? { ...one, color: 'yellow' } : one))
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    settle(() => tiles.paint(strokes, view(400, 100), { yellow: 'Y', ink: 'I' }))
    expect(made.map((one) => one.colours.join(''))).toEqual(['YI', 'YI'])
  })
})
describe('a zoom, a theme, and what is kept', () => {
  test('a zoom paints the new scale a frame at a time out of sight, and shows it in place of the old once it covers the view', () => {
    const strokes = plane(3_000)
    const { make, shelves } = surfaces()
    const tiles = new InkTiles(make)
    settle(() => tiles.paint(strokes, whole, palette))
    const closer = view(6000, 6000, 0.08)
    const before = strokesFilled()
    expect(tiles.paint(strokes, closer, palette)).toBe(true)
    expect(strokesFilled() - before).toBeLessThanOrEqual(FILLED_A_FRAME)
    const [old, next] = shelves
    expect(old?.shown && !old.gone).toBe(true)
    expect(next?.shown).toBe(false)
    expect(tiles.scale).toBeCloseTo(0.05)
    const frames = settle(() => tiles.paint(strokes, closer, palette))
    for (const filled of frames) expect(filled).toBeLessThanOrEqual(FILLED_A_FRAME)
    expect(old?.gone).toBe(true)
    expect(next?.shown).toBe(true)
    expect(tiles.scale).toBeCloseTo(0.08)
    check(next?.made ?? [], strokes, closer)
  })
  test('ink written while a zoom is still being painted shows on the picture in sight', () => {
    const strokes = plane(3_000)
    const { make, shelves } = surfaces()
    const tiles = new InkTiles(make)
    settle(() => tiles.paint(strokes, whole, palette))
    const closer = view(6000, 6000, 0.08)
    tiles.paint(strokes, closer, palette)
    const grown = [...strokes, drawn('new', 6000, 6000)]
    tiles.paint(grown, closer, palette)
    const shown = shelves.find((one) => one.shown && !one.gone)
    check(shown?.made ?? [], grown, shown?.scale === 0.05 ? whole : closer)
  })
  test('a new theme paints every tile again, showing the old ones until it has', () => {
    const strokes = plane(10_000)
    const tiles = new InkTiles(surfaces().make)
    const at = view(3000, 3000)
    settle(() => tiles.paint(strokes, at, palette))
    const filled = sum(settle(() => tiles.paint(strokes, at, { ink: 'white' })))
    expect(filled).toBe(sum([...expected(strokes, at).values()]))
  })
  test('a tile with nothing on it has no pixels', () => {
    const strokes = plane(4, 2, 2000)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    settle(() => tiles.paint(strokes, view(1000, 1000, 0.25), palette))
    expect(made).toHaveLength(expected(strokes, view(1000, 1000, 0.25)).size)
  })
  test('keeps a couple of screens of tiles however far the plane is panned', () => {
    const strokes = plane(10_000)
    const { made, make } = surfaces()
    const tiles = new InkTiles(make)
    for (let step = 0; step < 30; step++) {
      settle(() => tiles.paint(strokes, view(400 + step * 400, 3000), palette))
    }
    const screen = expected(strokes, view(3000, 3000)).size
    expect(made.length).toBeLessThanOrEqual(screen * 3 + 64)
  })
})
