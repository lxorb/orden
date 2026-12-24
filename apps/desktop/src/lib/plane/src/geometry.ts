import type { CanvasEdge, CanvasNode, Side } from '@orden/markdown/canvas'
import type { Point } from '@orden/markdown/plane'

export type { Point }
export interface Box extends Point {
  width: number
  height: number
}
export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left']
export const GRID = 20
export function snapped(value: number): number {
  return Math.round(value / GRID) * GRID
}
export function boxOf(node: CanvasNode): Box {
  return { x: node.x, y: node.y, width: node.width, height: node.height }
}
export const spotIn = (box: Box, across: number, down: number): Point => ({
  x: box.x + across * box.width,
  y: box.y + down * box.height,
})
export const centreOf = (box: Box): Point => spotIn(box, 0.5, 0.5)
export const cornersOf = (box: Box): Point[] => [
  spotIn(box, 0, 0),
  spotIn(box, 1, 0),
  spotIn(box, 1, 1),
  spotIn(box, 0, 1),
]
const OUTWARD: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
}
export function sidePoint(box: Box, side: Side): Point {
  const { x, y } = OUTWARD[side]
  return spotIn(box, (1 + x) / 2, (1 + y) / 2)
}
export function depthFrom(box: Box, side: Side, point: Point): number {
  const [out, edge] = [OUTWARD[side], sidePoint(box, side)]
  return (edge.x - point.x) * out.x + (edge.y - point.y) * out.y
}
export function facing(from: Point, to: Point, wide = 1, tall = 1): Side {
  const across = to.x - from.x
  const down = to.y - from.y
  if (Math.abs(across) * tall >= Math.abs(down) * wide) return across >= 0 ? 'right' : 'left'
  return down >= 0 ? 'bottom' : 'top'
}
export const facingSide = (from: Box, to: Box): Side => facing(centreOf(from), centreOf(to), from.width, from.height)
export interface EdgeEnds {
  from: Point
  to: Point
  fromSide: Side
  toSide: Side
}
export function edgeEnds(edge: CanvasEdge, from: Box, to: Box): EdgeEnds {
  const fromSide = edge.fromSide ?? facingSide(from, to)
  const toSide = edge.toSide ?? facingSide(to, from)
  return { from: sidePoint(from, fromSide), to: sidePoint(to, toSide), fromSide, toSide }
}
export function linesOf(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
): { edge: CanvasEdge; ends: EdgeEnds }[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return edges.flatMap((edge) => {
    const from = byId.get(edge.fromNode)
    const to = byId.get(edge.toNode)
    return from && to ? [{ edge, ends: edgeEnds(edge, boxOf(from), boxOf(to)) }] : []
  })
}
const LEAN = 0.4
const LEAST_LEAN = 24
export function edgeCurve(ends: EdgeEnds): [Point, Point, Point, Point] {
  const { from, to } = ends
  const away = Math.hypot(to.x - from.x, to.y - from.y)
  const lean = Math.max(LEAST_LEAN, away * LEAN)
  const out = OUTWARD[ends.fromSide]
  const back = OUTWARD[ends.toSide]
  return [
    from,
    { x: from.x + out.x * lean, y: from.y + out.y * lean },
    { x: to.x + back.x * lean, y: to.y + back.y * lean },
    to,
  ]
}
function reach(a: number, b: number, c: number, d: number): [number, number] {
  let least = Math.min(a, d)
  let most = Math.max(a, d)
  const p = -a + 3 * b - 3 * c + d
  const q = 2 * (a - 2 * b + c)
  const r = b - a
  const turns =
    Math.abs(p) < 1e-9
      ? Math.abs(q) < 1e-9
        ? []
        : [-r / q]
      : ((wide) => (wide < 0 ? [] : [(-q + Math.sqrt(wide)) / (2 * p), (-q - Math.sqrt(wide)) / (2 * p)]))(
          q * q - 4 * p * r,
        )
  for (const t of turns) {
    if (!(t > 0 && t < 1)) continue
    const u = 1 - t
    const at = u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d
    least = Math.min(least, at)
    most = Math.max(most, at)
  }
  return [least, most]
}
export function edgeBox(ends: EdgeEnds): Box {
  const [from, first, second, to] = edgeCurve(ends)
  const [x, right] = reach(from.x, first.x, second.x, to.x)
  const [y, bottom] = reach(from.y, first.y, second.y, to.y)
  return { x, y, width: right - x, height: bottom - y }
}
export function edgePath(ends: EdgeEnds): string {
  const [from, first, second, to] = edgeCurve(ends)
  return `M ${round(from.x)} ${round(from.y)} C ${round(first.x)} ${round(first.y)}, ${round(second.x)} ${round(second.y)}, ${round(to.x)} ${round(to.y)}`
}
function round(value: number): number {
  return Math.round(value * 2) / 2
}
function arrowAt(point: Point, side: Side) {
  const out = OUTWARD[side]
  return { x: point.x, y: point.y, angle: (Math.atan2(-out.y, -out.x) * 180) / Math.PI }
}
export const headsOf = (edge: CanvasEdge, ends: EdgeEnds): { x: number; y: number; angle: number }[] => [
  ...(edge.fromEnd === 'arrow' ? [arrowAt(ends.from, ends.fromSide)] : []),
  ...(edge.toEnd === 'none' ? [] : [arrowAt(ends.to, ends.toSide)]),
]
export function edgeMiddle(ends: EdgeEnds): Point {
  const [from, first, second, to] = edgeCurve(ends)
  return {
    x: (from.x + 3 * first.x + 3 * second.x + to.x) / 8,
    y: (from.y + 3 * first.y + 3 * second.y + to.y) / 8,
  }
}
export function within(box: Box, point: Point): boolean {
  return point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height
}
export function nodeAt(nodes: readonly CanvasNode[], point: Point, edge = 12): CanvasNode | null {
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index]
    if (!node) continue
    const box = boxOf(node)
    if (!within(grown(box, edge / 2), point)) continue
    if (node.type === 'group' && within(grown(box, -edge), point)) continue
    if (node.type === 'shape') {
      if (!within(box, point) && !isLineShape(node.shape)) continue
      if (!onShape(node, point, edge / 2)) continue
    }
    return node
  }
  return null
}
export type LineShape = 'line' | 'arrow' | 'elbow'
export function isLineShape(shape: string): shape is LineShape {
  return shape === 'line' || shape === 'arrow' || shape === 'elbow'
}
function onShape(node: CanvasNode & { type: 'shape' }, point: Point, reach: number): boolean {
  switch (node.shape) {
    case 'line':
    case 'arrow':
    case 'elbow':
      return alongPath(shapePath(node), point) <= reach
    case 'rect':
      return node.fill ? within(node, point) : !within(grown(node, -reach), point)
    case 'rhombus':
    case 'triangle': {
      const corners = shapePath(node)
      if (node.fill || node.text) return insidePolygon(corners, point)
      return alongPath([...corners, corners[0] ?? point], point) <= reach
    }
    case 'ellipse': {
      const middle = centreOf(node)
      const rx = Math.max(0.5, node.width / 2)
      const ry = Math.max(0.5, node.height / 2)
      const away = ((point.x - middle.x) / rx) ** 2 + ((point.y - middle.y) / ry) ** 2
      if (node.fill || node.text) return away <= 1
      const slack = reach / Math.min(rx, ry)
      return away <= (1 + slack) ** 2 && away >= Math.max(0, 1 - slack) ** 2
    }
  }
}
export function shapePath(node: CanvasNode & { type: 'shape' }): Point[] {
  const { from, to } = shapeLine(node)
  switch (node.shape) {
    case 'rhombus':
      return SIDES.map((side) => sidePoint(node, side))
    case 'triangle':
      return [spotIn(node, 0.5, 0), spotIn(node, 1, 1), spotIn(node, 0, 1)]
    case 'elbow':
      return [from, { x: to.x, y: from.y }, to]
    case 'line':
    case 'arrow':
    case 'rect':
    case 'ellipse':
      return [from, to]
  }
}
function alongPath(points: readonly (Point | undefined)[], point: Point): number {
  let least = Infinity
  for (let index = 1; index < points.length; index++) {
    const from = points[index - 1]
    const to = points[index]
    if (!from || !to) continue
    least = Math.min(least, awayFromSegment(point, from, to))
  }
  return least
}
export function insidePolygon(corners: readonly Point[], point: Point): boolean {
  let inside = false
  for (let one = 0, other = corners.length - 1; one < corners.length; other = one++) {
    const here = corners[one]
    const there = corners[other]
    if (!here || !there) continue
    const crosses =
      here.y > point.y !== there.y > point.y &&
      point.x < ((there.x - here.x) * (point.y - here.y)) / (there.y - here.y) + here.x
    if (crosses) inside = !inside
  }
  return inside
}
export function awayFromSegment(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = dx * dx + dy * dy
  const share = length === 0 ? 0 : ((point.x - from.x) * dx + (point.y - from.y) * dy) / length
  const along = Math.max(0, Math.min(1, share))
  const x = point.x - (from.x + along * dx)
  const y = point.y - (from.y + along * dy)
  return Math.sqrt(x * x + y * y)
}
export const grown = ({ x, y, width, height }: Box, by: number): Box => ({
  x: x - by,
  y: y - by,
  width: Math.max(0, width + 2 * by),
  height: Math.max(0, height + 2 * by),
})
export const wholeBox = ({ x, y, width, height }: Box): Box => ({
  x: Math.round(x),
  y: Math.round(y),
  width: Math.max(1, Math.round(width)),
  height: Math.max(1, Math.round(height)),
})
export function rectBetween(from: Point, to: Point): Box {
  return {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
  }
}
export function overlaps(one: Box, other: Box): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  )
}
export function caught(nodes: readonly CanvasNode[], band: Box): string[] {
  return nodes.filter((node) => overlaps(boxOf(node), band)).map((node) => node.id)
}
export function around(points: readonly Point[]): Box | null {
  const [first] = points
  if (!first) return null
  let { x: left, x: right, y: top, y: bottom } = first
  for (const { x, y } of points) {
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    if (y > bottom) bottom = y
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}
export const bounds = (boxes: readonly Box[]): Box | null =>
  around(boxes.flatMap((box) => [box, { x: box.x + box.width, y: box.y + box.height }]))
export const union = (one: Box | null, other: Box | null): Box | null =>
  one && other ? bounds([one, other]) : (one ?? other)
export function insideGroup(group: Box, node: Box): boolean {
  return (
    node.x >= group.x &&
    node.y >= group.y &&
    node.x + node.width <= group.x + group.width &&
    node.y + node.height <= group.y + group.height
  )
}
export function containing<T>(items: readonly T[], box: (one: T) => Box): (group: Box) => T[] {
  const rows = items.map((item) => ({ item, box: box(item) })).sort((one, other) => one.box.x - other.box.x)
  const before = (x: number, met: boolean): number => {
    let [low, high] = [0, rows.length]
    while (low < high) {
      const middle = (low + high) >> 1
      const left = rows[middle]?.box.x ?? 0
      if (left < x || (met && left === x)) low = middle + 1
      else high = middle
    }
    return low
  }
  return (group) =>
    rows
      .slice(before(group.x, false), before(group.x + group.width, true))
      .flatMap((row) => (insideGroup(group, row.box) ? [row.item] : []))
}
export function gathered(
  groups: readonly CanvasNode[],
  moving: Set<string>,
  inside: () => (group: Box) => CanvasNode[],
): CanvasNode[] {
  const waiting = groups.slice()
  const reached: CanvasNode[] = []
  for (let group = waiting.pop(); group; group = waiting.pop()) {
    reached.push(group)
    for (const node of inside()(boxOf(group))) {
      if (moving.has(node.id)) continue
      moving.add(node.id)
      if (node.type === 'group') waiting.push(node)
    }
  }
  return reached
}
const PULLS = {
  nw: { x: -1, y: -1 },
  n: { x: 0, y: -1 },
  ne: { x: 1, y: -1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: 1 },
  s: { x: 0, y: 1 },
  sw: { x: -1, y: 1 },
  w: { x: -1, y: 0 },
} as const
export type HandleId = keyof typeof PULLS
export const handlesOf = (box: Box): { id: HandleId; at: Point }[] =>
  (Object.keys(PULLS) as HandleId[]).map((id) => ({
    id,
    at: spotIn(box, (PULLS[id].x + 1) / 2, (PULLS[id].y + 1) / 2),
  }))
function pulledSide(from: number, length: number, way: -1 | 0 | 1, by: number, least: number): [number, number] {
  if (way === 0) return [from, length]
  if (way > 0) return [from, Math.max(least, Math.round(length + by))]
  const start = Math.min(Math.round(from + by), from + length - least)
  return [start, from + length - start]
}
export function resizedBox(box: Box, handle: HandleId, dx: number, dy: number, least: number): Box {
  const pull = PULLS[handle]
  const [x, width] = pulledSide(box.x, box.width, pull.x, dx, least)
  const [y, height] = pulledSide(box.y, box.height, pull.y, dy, least)
  return { x, y, width, height }
}
export function keptAspect(was: Box, now: Box, handle: HandleId, least: number): Box {
  if (was.width < 1 || was.height < 1) return now
  const pull = PULLS[handle]
  const ratio = was.width / was.height
  const grew = (side: 'width' | 'height') => Math.abs(now[side] - was[side]) / was[side]
  const acrossLed = pull.y === 0 || (pull.x !== 0 && grew('width') >= grew('height'))
  const width = acrossLed ? now.width : Math.max(least, Math.round(now.height * ratio))
  const height = acrossLed ? Math.max(least, Math.round(now.width / ratio)) : now.height
  const held = (way: -1 | 0 | 1, at: 'x' | 'y', side: 'width' | 'height', length: number) =>
    Math.round(way === 0 ? was[at] + was[side] / 2 - length / 2 : way < 0 ? now[at] + now[side] - length : now[at])
  return { x: held(pull.x, 'x', 'width', width), y: held(pull.y, 'y', 'height', height), width, height }
}
export const shapeLine = (node: CanvasNode & { type: 'shape' }): { from: Point; to: Point } => ({
  from: spotIn(node, 0, node.up ? 1 : 0),
  to: spotIn(node, 1, node.up ? 0 : 1),
})
