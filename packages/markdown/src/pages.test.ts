import { describe, expect, test } from 'vitest'
import { linearly } from '../../../scripts/growth'
import {
  type Canvas,
  type CanvasEdge,
  type CanvasNode,
  emptyCanvas,
  type InkStroke,
  isPage,
  type PageNode,
  PAPERS,
  readCanvas,
  writeCanvas,
} from './canvas'
import {
  added,
  blankPages,
  columnHeight,
  GROWTH,
  GUTTER,
  grown,
  holderOf,
  laidOut,
  lowestOf,
  moved,
  newPage,
  onPage,
  pageAt,
  pageCount,
  pagesFromPdf,
  pageShowing,
  pagesOf,
  paperOf,
  removed,
  reshaped,
  settled,
} from './pages'

type Box = Record<'x' | 'y' | 'width' | 'height', number>
const TALL = PAPERS.a4.height
const NEXT = TALL + GUTTER
const page = (id: string, extra: Partial<PageNode> = {}): PageNode => ({ ...newPage(), id, ...extra })
const card = (id: string, box: Box): CanvasNode => ({ id, type: 'text', text: '', ...box })
const stroke = (id: string, ...points: [number, number][]): InkStroke => ({
  id,
  tool: 'pen',
  color: '1',
  size: 2,
  points: points.map(([x, y]) => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 })),
})
const notebook = (pages: PageNode[], cards: CanvasNode[] = [], ink: InkStroke[] = []): Canvas => ({
  ...emptyCanvas(),
  nodes: [...laidOut(pages), ...cards],
  ink,
})
const names = (canvas: Canvas) => canvas.nodes.map((node) => node.id)
const pageNames = (canvas: Canvas) => pagesOf(canvas).map((one) => one.id)
const yOf = (canvas: Canvas, id: string) =>
  canvas.nodes.find((node) => node.id === id)?.y ?? canvas.ink.find((one) => one.id === id)?.points[0]?.y

describe('a notebook as a file', () => {
  test.each(['a4', 'letter', 'long'] as const)(
    'a new one is one blank page of %s, written as the spec has it',
    (paper) => {
      const { width, height } = PAPERS[paper]
      const written = blankPages(paper)
      const [only] = pagesOf(readCanvas(written))
      expect(only).toMatchObject({ paper, pattern: 'blank', width, height })
      expect(JSON.parse(written)).toMatchObject({
        nodes: [{ id: only?.id, type: 'group', label: 'Page 1' }],
        orden: { pages: [{ id: only?.id }] },
      })
    },
  )
  test('one of a PDF has its pages, each its own size and paper, and reads back whole', () => {
    const canvas = pagesFromPdf('Paper.pdf', [PAPERS.letter, PAPERS.a4, { width: 400, height: 1200 }])
    expect(JSON.parse(writeCanvas(canvas)).nodes).toMatchObject(
      [1, 2, 3].map((at) => ({ type: 'file', file: 'Paper.pdf', subpath: `#page=${at}` })),
    )
    expect(pagesOf(canvas).map((one) => one.paper)).toEqual(['letter', 'a4', 'a4'])
    expect(pagesOf(canvas)[2]).toMatchObject({ width: 400, height: 1200, page: 3 })
    const ruled = reshaped(added(canvas).canvas, pageNames(canvas)[0] ?? '', { pattern: 'grid', spacing: 'large' })
    expect(readCanvas(writeCanvas(ruled))).toEqual(ruled)
    expect([pageCount(ruled), pageCount(pagesFromPdf('Paper.pdf', [])), pageCount(emptyCanvas())]).toEqual([4, 1, 0])
  })
  test('a page is one only where the file says so of a thing that can be one', () => {
    const pages = [
      { id: 'card', pattern: 'lines' },
      { id: 'frame', pattern: 'lines', spacing: 'huge' },
    ]
    const box = { x: 0, y: 0, width: 794, height: 1123 }
    const nodes = [card('card', box), { id: 'frame', type: 'group', ...box }, { id: 'lost', type: 'group', ...box }]
    const canvas = readCanvas(JSON.stringify({ nodes, edges: [], orden: { version: 1, pages } }))
    expect(canvas.nodes.map((node) => node.type)).toEqual(['text', 'page', 'group'])
    expect(canvas.nodes[1]).toEqual({ id: 'frame', type: 'page', ...box, paper: 'a4', pattern: 'lines' })
  })
  test('the paper it holds is the note with .pdf after it, and nothing else is', () => {
    expect(paperOf('/s/Lecture 4.pages')).toBe('/s/Lecture 4.pages.pdf')
    expect(holderOf('/s/Lecture 4.PAGES.PDF')).toBe('/s/Lecture 4.PAGES')
    expect(holderOf('/s/Lecture 4.pdf')).toBeNull()
    expect(holderOf('/s/Lecture 4.pages')).toBeNull()
  })
})

describe('the column', () => {
  test('has the pages top to bottom on one middle, and is the very same one once settled', () => {
    const pages = laidOut([page('a'), page('b', { width: 500 }), page('c')])
    expect(pages.map((one) => [one.x, one.y])).toEqual([
      [-PAPERS.a4.width / 2, 0],
      [-250, NEXT],
      [-PAPERS.a4.width / 2, 2 * NEXT],
    ])
    expect(laidOut(pages)[1]).toBe(pages[1])
    const canvas = notebook(pages)
    expect(settled(canvas)).toBe(canvas)
    expect([columnHeight(pages), columnHeight([])]).toEqual([3 * TALL + 2 * GUTTER, 0])
  })
  test('says which page a point is on, and which is looked at', () => {
    const pages = laidOut([page('a'), page('b'), page('c')])
    const at = [10, NEXT + 10, TALL + 5].map((y) => pageAt(pages, { x: 0, y })?.id)
    expect(at).toEqual(['a', 'b', undefined])
    expect([0, NEXT, 99_999].map((top) => pageShowing(pages, top, 600))).toEqual([1, 2, 3])
    expect(pageShowing([], 0, 600)).toBe(0)
  })
})

describe('a page', () => {
  test('is added at the end or after another, on its paper and ruling', () => {
    const ruled = reshaped(notebook([page('a'), page('b')]), 'a', { pattern: 'dots', spacing: 'large' })
    const { canvas, id } = added(ruled, 'a')
    expect(pageNames(canvas)).toEqual(['a', id, 'b'])
    expect(pagesOf(canvas)[1]).toMatchObject({ pattern: 'dots', spacing: 'large', y: NEXT })
    const last = added(ruled)
    expect(pageNames(last.canvas)).toEqual(['a', 'b', last.id])
    expect(pagesOf(last.canvas)[2]?.pattern).toBe('blank')
  })
  test('of medium spacing says nothing of it', () => {
    const start = notebook([page('a')])
    const back = reshaped(reshaped(start, 'a', { pattern: 'grid', spacing: 'small' }), 'a', { spacing: 'medium' })
    expect(pagesOf(back)[0]).not.toHaveProperty('spacing')
    expect(reshaped(back, 'a', { spacing: 'medium' }).nodes[0]).toBe(back.nodes[0])
  })
  test('is not taken away where it is the last, nor moved to where it is', () => {
    const one = notebook([page('a')])
    expect(removed(one, 'a')).toBe(one)
    expect(moved(one, 'a', 3)).toBe(one)
    expect(moved(one, 'nothing', 3)).toBe(one)
  })
  test('that is long grows in whole steps to hold what reaches past it, and A4 never does', () => {
    const start = notebook([page('a')])
    const long = reshaped(start, 'a', { paper: 'long' })
    const taller = grown(long, new Map([['a', TALL + 400]]))
    const height = pagesOf(taller)[0]?.height ?? 0
    expect(height).toBeGreaterThan(TALL + 400)
    expect((height - TALL) % GROWTH).toBe(0)
    expect(grown(long, new Map([['a', 10]]))).toBe(long)
    expect(grown(start, new Map([['a', 9_000]]))).toBe(start)
    expect(pagesOf(reshaped(taller, 'a', { paper: 'a4' }))[0]?.height).toBe(TALL)
  })
  const low = card('low', { x: 0, y: TALL - 150, width: 80, height: 200 })
  const high = card('high', { x: 0, y: NEXT - 50, width: 80, height: 200 })
  const over = stroke('over', [0, NEXT - 20], [0, NEXT + 300])
  test('takes along the cards and strokes that lie on it, over its edge or not', () => {
    const canvas = notebook([page('a'), page('b'), page('c')], [low, high], [over])
    const without = removed(canvas, 'b')
    expect([names(without), without.ink, yOf(without, 'low')]).toEqual([['a', 'c', 'low'], [], TALL - 150])
    const edge: CanvasEdge = { id: 'e', fromNode: 'low', fromSide: 'right', toNode: 'high', toSide: 'left' }
    const joined = { ...canvas, edges: [edge] }
    expect([removed(joined, 'b').edges, removed(joined, 'c').edges]).toEqual([[], [edge]])
    const first = removed(canvas, 'a')
    expect([names(first), yOf(first, 'high'), yOf(first, 'over')]).toEqual([['b', 'c', 'high'], -50, -20])
    const turned = moved(canvas, 'a', 2)
    expect(names(turned)).toEqual(['b', 'c', 'a', 'low', 'high'])
    expect(['low', 'high', 'over'].map((id) => yOf(turned, id))).toEqual([2 * NEXT + TALL - 150, -50, -20])
    const long = notebook([page('a', { paper: 'long' }), page('b')], [low, high], [over])
    const taller = grown(long, new Map([['a', TALL + 400]]))
    const by = (pagesOf(taller)[1]?.y ?? 0) - NEXT
    expect(['low', 'high', 'over'].map((id) => yOf(taller, id))).toEqual([TALL - 150, NEXT - 50 + by, NEXT - 20 + by])
  })
})

describe('a notebook with many pages and strokes', () => {
  function annotated(count: number, long = false): Canvas {
    let state = 7
    const next = () => ((state = (state * 1103515245 + 12345) % 2147483648), state / 2147483648)
    const across = () => (next() - 0.5) * PAPERS.a4.width * 1.6
    const down = () => next() * count * NEXT
    return notebook(
      Array.from({ length: count }, (_, at) => page(`p${at}`, long && at % 3 !== 1 ? { paper: 'long' } : {})),
      Array.from({ length: count * 2 }, (_, at) =>
        card(`c${at}`, { x: across(), y: down(), width: 40 + next() * 400, height: 20 + next() * 900 }),
      ),
      Array.from({ length: count * 20 }, (_, at) => {
        const [x, y] = [across(), down()]
        return stroke(`s${at}`, [x, y], [x + next() * 300, y + next() * 900])
      }),
    )
  }
  const boxOf = ({ points }: InkStroke): Box => {
    const [xs, ys] = [points.map((one) => one.x), points.map((one) => one.y)]
    const [x, y] = [Math.min(...xs), Math.min(...ys)]
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
  }
  const shared = (one: Box, other: Box) => {
    const across = Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x)
    const down = Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y)
    return across > 0 && down > 0 ? across * down : 0
  }
  function askingEvery(pages: readonly PageNode[], box: Box, at: { x: number; y: number }): string | undefined {
    const held = pages.find((one) => onPage({ points: [at] }, one))
    const most = pages.reduce((best, one) => (shared(box, one) > shared(box, best) ? one : best))
    return held?.id ?? (shared(box, most) ? most.id : undefined)
  }
  test('moves and takes away what is on a page, the same as asking every page', () => {
    const canvas = annotated(40)
    const pages = pagesOf(canvas)
    const owners = new Map<string, string | undefined>()
    for (const node of canvas.nodes) {
      const middle = { x: node.x + node.width / 2, y: node.y + node.height / 2 }
      if (!isPage(node)) owners.set(node.id, askingEvery(pages, node, middle))
    }
    for (const one of canvas.ink) owners.set(one.id, askingEvery(pages, boxOf(one), one.points[0]!))
    for (const gone of ['p0', 'p17', 'p39']) {
      const left = removed(canvas, gone)
      const kept = new Set([...left.nodes, ...left.ink].map((one) => one.id))
      for (const [id, owner] of owners) expect(kept.has(id)).toBe(owner !== gone)
    }
    const turned = moved(canvas, 'p0', 20)
    for (const [id, owner] of owners) {
      const by = owner === undefined ? 0 : (yOf(turned, owner) ?? 0) - (yOf(canvas, owner) ?? 0)
      expect((yOf(turned, id) ?? 0) - (yOf(canvas, id) ?? 0)).toBeCloseTo(by, 6)
    }
  })
  test('knows how far down each long page is written, the same as asking every page', () => {
    const canvas = annotated(30, true)
    const long = pagesOf(canvas).filter((one) => one.paper === 'long')
    const reach = (sheet: PageNode) =>
      Math.max(
        sheet.y,
        ...canvas.nodes
          .filter((node) => node.id !== sheet.id && shared(node, sheet))
          .map((node) => node.y + node.height),
        ...canvas.ink.filter((one) => onPage(one, sheet)).map((one) => boxOf(one).y + boxOf(one).height),
      )
    expect(lowestOf(canvas, boxOf)).toEqual(new Map(long.map((sheet) => [sheet.id, reach(sheet)])))
  })
  test('works in time that grows with pages and strokes, not their product', () => {
    const made = new Map<number, [Canvas, Canvas]>()
    linearly((count) => {
      const [plain, long] = made.get(count) ?? [annotated(count), annotated(count, true)]
      made.set(count, [plain, long])
      lowestOf(long, boxOf)
      added(plain, 'p0')
      moved(plain, 'p0', count - 1)
      return removed(plain, 'p0')
    }, 800)
  })
})
