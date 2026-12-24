import {
  type Canvas,
  type CanvasEdge,
  type CanvasNode,
  emptyCanvas,
  endless,
  freshId,
  type InkStroke,
  isPage,
  type PageNode,
  PAPERS,
  type Paper,
  paperSized,
  type Pattern,
  type Spacing,
  type Thing,
  writeCanvas,
} from './canvas'
import { equal } from './equal'

export const GUTTER = 40
export const GROWTH = 600
const HEADROOM = 240
export const pagesOf = (canvas: Canvas): PageNode[] => canvas.nodes.filter(isPage)
export const pageCount = (canvas: Canvas): number =>
  canvas.nodes.reduce((count, node) => (isPage(node) ? count + 1 : count), 0)
export function laidOut(pages: readonly PageNode[]): PageNode[] {
  let y = 0
  const out: PageNode[] = []
  for (const page of pages) {
    const x = -Math.round(page.width / 2)
    out.push(page.x === x && page.y === y ? page : { ...page, x, y })
    y += page.height + GUTTER
  }
  return out
}
export type Corner = Readonly<Pick<PageNode, 'id' | 'x' | 'y'>>
export interface Placed<T extends Thing = Thing> {
  readonly id: string
  readonly page: Corner | null
  readonly drawn: T
}
export type Placing = <T extends Thing>(thing: T) => Placed<T>
export function placing(pages: readonly PageNode[]): Placing {
  const column = columnOf(pages)
  const under = (thing: Thing): PageNode | null => {
    if ('fromNode' in thing) return null
    if (!('points' in thing) && isPage(thing)) return thing
    if (!pages.length) return null
    return 'points' in thing ? inkOwnerOf(thing, column) : ownerOf(thing, column)
  }
  return (thing) => ({ id: thing.id, page: under(thing), drawn: thing })
}
export const pagesUnder = (things: readonly Placed[]): Set<string> =>
  new Set(things.flatMap(({ id, page }) => (page && page.id !== id ? [page.id] : [])))
export const joining = (edges: readonly CanvasEdge[], ends: { has(id: string): boolean }): CanvasEdge[] =>
  edges.filter((edge) => ends.has(edge.fromNode) && ends.has(edge.toNode))
export function movedBy<T extends Thing>(thing: T, x: number, y: number): T {
  if (!x && !y) return thing
  if ('points' in thing)
    return { ...thing, points: thing.points.map((one) => ({ ...one, x: one.x + x, y: one.y + y })) }
  return 'x' in thing ? { ...thing, x: thing.x + x, y: thing.y + y } : thing
}
const SAME_PLACE = 1e-6
export const sameCorner = ({ page: one }: Placed, { page: other }: Placed): boolean =>
  one?.x === other?.x && one?.y === other?.y
export function samePlaced(one: Placed, other: Placed): boolean {
  if (one.page?.id !== other.page?.id) return false
  const [x, y] = one.page && other.page ? [other.page.x - one.page.x, other.page.y - one.page.y] : [0, 0]
  return equal(movedBy(one.drawn, x, y), other.drawn, x || y ? SAME_PLACE : 0)
}
export function shiftsOn(pages: readonly PageNode[]): (was: Corner | null) => [number, number] {
  const now = new Map(laidOut(pages).map((page) => [page.id, page]))
  return (was) => {
    const is = was && now.get(was.id)
    return is ? [is.x - was.x, is.y - was.y] : [0, 0]
  }
}
export function laidOnPages(
  nodes: readonly Placed<CanvasNode>[],
  ink: readonly Placed<InkStroke>[],
): Pick<Canvas, 'nodes' | 'ink'> {
  const shift = shiftsOn(nodes.map((one) => one.drawn).filter(isPage))
  const laid = <T extends Thing>({ page, drawn }: Placed<T>): T => movedBy(drawn, ...shift(page))
  return { nodes: nodes.map(laid), ink: ink.map(laid) }
}
export function settled(canvas: Canvas, before: readonly PageNode[] = pagesOf(canvas)): Canvas {
  const pages = pagesOf(canvas)
  if (laidOut(pages).every((page, at) => page === pages[at])) return canvas
  const placed = placing(before)
  return { ...canvas, ...laidOnPages(canvas.nodes.map(placed), canvas.ink.map(placed)) }
}
export const columnHeight = (pages: readonly PageNode[]): number =>
  pages.reduce((tall, page) => tall + page.height + GUTTER, 0) - (pages.length ? GUTTER : 0)
type Size = Pick<PageNode, 'width' | 'height'>
type Sheet = Omit<PageNode, 'id' | 'type' | 'x' | 'y' | 'width' | 'height'>
const pageOf = ({ width, height }: Size, sheet: Sheet): PageNode => ({
  id: freshId(),
  type: 'page',
  x: -Math.round(width / 2),
  y: 0,
  width,
  height,
  ...sheet,
})
export const newPage = (paper: Paper = 'a4', pattern: Pattern = 'blank', spacing?: Spacing): PageNode =>
  pageOf(PAPERS[paper], { paper, pattern, ...(spacing && spacing !== 'medium' ? { spacing } : {}) })
export function added(canvas: Canvas, after: string | null = null): { canvas: Canvas; id: string } {
  const pages = pagesOf(canvas)
  const from = after === null ? pages.at(-1) : pages.find((one) => one.id === after)
  const page = newPage(from?.paper, from?.pattern, from?.spacing)
  const at = canvas.nodes.findIndex((node) => node.id === after)
  const nodes = [...canvas.nodes]
  nodes.splice(at < 0 ? nodes.length : at + 1, 0, page)
  return { canvas: settled({ ...canvas, nodes }, pages), id: page.id }
}
export function removed(canvas: Canvas, id: string): Canvas {
  const pages = pagesOf(canvas)
  if (pages.length < 2 || !pages.some((page) => page.id === id)) return canvas
  const placed = placing(pages)
  const stays = (thing: Thing) => placed(thing).page?.id !== id
  const [nodes, ink] = [canvas.nodes.filter(stays), canvas.ink.filter(stays)]
  const edges = joining(canvas.edges, new Set(nodes.map((node) => node.id)))
  return settled({ ...canvas, nodes, edges, ink }, pages)
}
export function moved(canvas: Canvas, id: string, to: number): Canvas {
  const pages = pagesOf(canvas)
  const page = pages.find((one) => one.id === id)
  const target = Math.min(Math.max(0, Math.round(to)), pages.length - 1)
  if (!page || pages[target] === page) return canvas
  const order = pages.filter((one) => one !== page)
  order.splice(target, 0, page)
  let next = 0
  const nodes = canvas.nodes.map((node) => (isPage(node) ? (order[next++] ?? node) : node))
  return settled({ ...canvas, nodes }, pages)
}
interface Box {
  x: number
  y: number
  width: number
  height: number
}
function overlap(thing: Box, box: Box): number {
  const across = Math.min(thing.x + thing.width, box.x + box.width) - Math.max(thing.x, box.x)
  const down = Math.min(thing.y + thing.height, box.y + box.height) - Math.max(thing.y, box.y)
  return across > 0 && down > 0 ? across * down : 0
}
type Column = (top: number, bottom: number) => readonly PageNode[]
function columnOf(pages: readonly PageNode[]): Column {
  const stacked = pages.every((page, at) => {
    const above = pages[at - 1]
    return page.height >= 0 && (!above || page.y >= above.y + above.height)
  })
  if (!stacked) return () => pages
  return (top, bottom) => {
    const from = firstEndingBelow(pages, top)
    let to = from
    while (to < pages.length && (pages[to]?.y ?? 0) <= bottom) to++
    return pages.slice(from, to)
  }
}
const holds = (page: Box, x: number, y: number): boolean =>
  x >= page.x && x < page.x + page.width && y >= page.y && y < page.y + page.height
function firstEndingBelow(pages: readonly Box[], y: number): number {
  let low = 0
  let high = pages.length
  while (low < high) {
    const middle = (low + high) >> 1
    const page = pages[middle]
    if (page && page.y + page.height > y) high = middle
    else low = middle + 1
  }
  return low
}
function ownerOf(thing: Box, column: Column): PageNode | null {
  const near = column(thing.y, thing.y + thing.height)
  const held = near.find((page) => holds(page, thing.x + thing.width / 2, thing.y + thing.height / 2))
  if (held) return held
  let best: PageNode | null = null
  let most = 0
  for (const page of near) {
    const area = overlap(thing, page)
    if (area > most) [best, most] = [page, area]
  }
  return best
}
export function reshaped(
  canvas: Canvas,
  id: string,
  change: { paper?: Paper; pattern?: Pattern; spacing?: Spacing },
): Canvas {
  const nodes = canvas.nodes.map((node) => {
    if (node.id !== id || !isPage(node)) return node
    const { paper, pattern, spacing = 'medium' } = { ...node, ...change }
    if (paper === node.paper && pattern === node.pattern && spacing === (node.spacing ?? 'medium')) return node
    const { width, height } = PAPERS[paper]
    const next: PageNode = { ...node, paper, pattern, spacing, width, height }
    if (endless(paper)) next.height = Math.max(height, node.height)
    if (spacing === 'medium') delete next.spacing
    return next
  })
  return settled({ ...canvas, nodes }, pagesOf(canvas))
}
export function lowestOf(canvas: Canvas, boxOf: (stroke: InkStroke) => Box): Map<string, number> {
  const long = pagesOf(canvas).filter((page) => endless(page.paper))
  const lowest = new Map(long.map((page) => [page.id, page.y]))
  if (!long.length) return lowest
  const column = columnOf(long)
  const lift = ({ id }: PageNode, { y, height }: Box) => lowest.set(id, Math.max(lowest.get(id) ?? y, y + height))
  for (const node of canvas.nodes) {
    if (isPage(node)) continue
    for (const page of column(node.y, node.y + node.height)) if (overlap(node, page)) lift(page, node)
  }
  for (const stroke of canvas.ink) {
    const page = holderOfInk(stroke, column)
    if (page) lift(page, boxOf(stroke))
  }
  return lowest
}
export function grown(canvas: Canvas, lowest: ReadonlyMap<string, number>): Canvas {
  const nodes = canvas.nodes.map((node) => {
    if (!isPage(node) || !endless(node.paper)) return node
    const wanted = (lowest.get(node.id) ?? -Infinity) + HEADROOM - node.y
    if (wanted <= node.height) return node
    return { ...node, height: node.height + Math.ceil((wanted - node.height) / GROWTH) * GROWTH }
  })
  if (nodes.every((node, at) => node === canvas.nodes[at])) return canvas
  return settled({ ...canvas, nodes }, pagesOf(canvas))
}
export const emptyPages = (paper: Paper = 'a4'): Canvas => ({
  ...emptyCanvas(),
  nodes: [newPage(paper)],
})
export const blankPages = (paper: Paper = 'a4'): string => writeCanvas(emptyPages(paper))
export function pagesFromPdf(file: string, sizes: readonly Size[]): Canvas {
  const nodes = sizes.map((size, at) => {
    const [width, height] = [Math.max(1, Math.round(size.width)), Math.max(1, Math.round(size.height))]
    return pageOf({ width, height }, { paper: paperSized(width, height), pattern: 'blank', file, page: at + 1 })
  })
  return settled({ ...emptyCanvas(), nodes: nodes.length ? nodes : [newPage()] })
}
interface Point {
  readonly x: number
  readonly y: number
}
export const pageAt = (pages: readonly PageNode[], { x, y }: Point): PageNode | null =>
  pages.find((page) => holds(page, x, y)) ?? null
export function pageShowing(pages: readonly PageNode[], top: number, height: number): number {
  const at = pages.findIndex((page) => top + height / 2 < page.y + page.height + GUTTER / 2)
  return at < 0 ? pages.length : at + 1
}
interface Drawn {
  readonly points: readonly Point[]
}
function holderOfInk({ points: [first] }: Drawn, column: Column): PageNode | null {
  return first ? pageAt(column(first.y, first.y), first) : null
}
function inkOwnerOf(stroke: Drawn, column: Column): PageNode | null {
  if (!stroke.points.length) return null
  const held = holderOfInk(stroke, column)
  if (held) return held
  const [xs, ys] = [stroke.points.map((one) => one.x), stroke.points.map((one) => one.y)]
  const x = xs.reduce((low, one) => Math.min(low, one))
  const y = ys.reduce((low, one) => Math.min(low, one))
  const width = xs.reduce((high, one) => Math.max(high, one)) - x
  const height = ys.reduce((high, one) => Math.max(high, one)) - y
  return ownerOf({ x, y, width, height }, column)
}
export { holderOf, pairOf, paperOf } from './links'
