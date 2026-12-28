import {
  type Canvas,
  type CanvasEdge,
  type CanvasNode,
  freshId,
  type InkStroke,
  type Shape,
  type Side,
  type TextAlign,
  textSized,
} from '@orden/markdown/canvas'
import {
  bounds,
  boxOf,
  type Box,
  containing,
  edgeBox,
  gathered,
  GRID,
  grown,
  type HandleId,
  isLineShape,
  keptAspect,
  linesOf,
  overlaps,
  type Point,
  rectBetween,
  resizedBox,
  snapped,
  wholeBox,
} from './geometry'
import { erased, type InkTransform, nearStroke, strokeBox, transformed } from './ink'

function restyled(
  canvas: Canvas,
  picked: Iterable<string>,
  how: {
    node?: (node: CanvasNode) => CanvasNode
    edge?: (edge: CanvasEdge) => CanvasEdge
    stroke?: (stroke: InkStroke) => InkStroke
  },
): Canvas {
  const chosen = new Set(picked)
  const each = <T extends { id: string }>(all: T[], change?: (one: T) => T): T[] =>
    change ? all.map((one) => (chosen.has(one.id) ? change(one) : one)) : all
  return {
    ...canvas,
    nodes: each(canvas.nodes, how.node),
    edges: each(canvas.edges, how.edge),
    ink: each(canvas.ink, how.stroke),
  }
}
function put<T extends object, K extends keyof T & string>(one: T, key: K, value: T[K] | null): T {
  const rest = Object.fromEntries(Object.entries(one).filter(([name]) => name !== key))
  return { ...rest, ...(value === null ? {} : { [key]: value }) } as T
}
function nodeById(canvas: Canvas, id: string): CanvasNode | undefined {
  return canvas.nodes.find((node) => node.id === id)
}
export function reacher(canvas: Canvas): (picked: readonly string[]) => Set<string> {
  const groups = new Map<string, CanvasNode>()
  for (const node of canvas.nodes) if (node.type === 'group') groups.set(node.id, node)
  let cards: ((group: Box) => CanvasNode[]) | null = null
  let strokes: ((group: Box) => InkStroke[]) | null = null
  const inside = () =>
    (cards ??= containing(
      canvas.nodes.filter((node) => !node.locked),
      boxOf,
    ))
  return (picked) => {
    const going = new Set(picked)
    if (!groups.size) return going
    const chosen = [...going].flatMap((id) => groups.get(id) ?? [])
    const reached = gathered(chosen, going, inside)
    if (!reached.length || !canvas.ink.length) return going
    strokes ??= containing(canvas.ink, strokeBox)
    for (const group of reached) {
      for (const stroke of strokes(boxOf(group))) going.add(stroke.id)
    }
    return going
  }
}
export function reach(canvas: Canvas, picked: readonly string[]): Set<string> {
  return reacher(canvas)(picked)
}
export function idSet(ids: readonly string[]): ReadonlySet<string> {
  return new Set(ids)
}
export function pickedBox(canvas: Canvas, picked: readonly string[]): Box | null {
  if (!picked.length) return null
  const wanted = new Set(picked)
  const cards = canvas.nodes.filter((node) => wanted.has(node.id))
  const ink = cards.length < wanted.size ? canvas.ink.filter((stroke) => wanted.has(stroke.id)) : []
  return bounds([...cards, ...ink.map(strokeBox)])
}
export function planeBox(canvas: Canvas): Box | null {
  const edges = linesOf(canvas.nodes, canvas.edges).map(({ ends }) => edgeBox(ends))
  return bounds([...canvas.nodes, ...canvas.ink.map(strokeBox), ...edges])
}
const INK_STEPS = 10
export function movedBy(canvas: Canvas, picked: readonly string[], dx: number, dy: number): Canvas {
  const moving = reach(canvas, picked)
  const whole = canvas.nodes.some((node) => moving.has(node.id))
  const step = whole ? 1 : INK_STEPS
  const across = Math.round(dx * step) / step
  const down = Math.round(dy * step) / step
  return restyled(canvas, moving, {
    node: (node) => ({ ...node, x: node.x + across, y: node.y + down }),
    stroke: (stroke) => transformed(stroke, { dx: across, dy: down }),
  })
}
const LEAST = GRID * 2
export function resizedPick(
  canvas: Canvas,
  picked: readonly string[],
  handle: HandleId,
  dx: number,
  dy: number,
  aspect = false,
): Canvas {
  const was = pickedBox(canvas, picked)
  if (!was || was.width < 1 || was.height < 1) return canvas
  const pulled = resizedBox(was, handle, dx, dy, LEAST)
  const now = aspect ? keptAspect(was, pulled, handle, LEAST) : pulled
  const sx = now.width / was.width
  const sy = now.height / was.height
  const by = { dx: now.x - was.x * sx, dy: now.y - was.y * sy, sx, sy }
  return restyled(canvas, picked, {
    node: (node) => ({
      ...node,
      x: Math.round(now.x + (node.x - was.x) * sx),
      y: Math.round(now.y + (node.y - was.y) * sy),
      width: Math.max(1, Math.round(node.width * sx)),
      height: Math.max(1, Math.round(node.height * sy)),
    }),
    stroke: (stroke) => transformed(stroke, by),
  })
}
export const inkCarried = (canvas: Canvas, picked: readonly string[], how: Partial<InkTransform>): Canvas =>
  restyled(canvas, picked, { stroke: (stroke) => transformed(stroke, how) })
export function withNode(canvas: Canvas, node: CanvasNode): Canvas {
  return { ...canvas, nodes: [...canvas.nodes, node] }
}
export function withGroup(canvas: Canvas, group: CanvasNode): Canvas {
  return { ...canvas, nodes: [group, ...canvas.nodes] }
}
export function withShape(
  canvas: Canvas,
  shape: Shape,
  from: Point,
  to: Point,
  colour?: string,
): { canvas: Canvas; id: string } {
  const id = freshId()
  const node: CanvasNode = {
    id,
    type: 'shape',
    shape,
    ...wholeBox(rectBetween(from, to)),
    ...(colour === undefined ? {} : { color: colour }),
    ...(isLineShape(shape) && (to.y - from.y) * (to.x - from.x) < 0 ? { up: true } : {}),
  }
  return { canvas: withNode(canvas, node), id }
}
const FRAME_ROOM = GRID * 2
export function grouped(canvas: Canvas, picked: readonly string[]): { canvas: Canvas; id: string } {
  const box = pickedBox(canvas, picked)
  if (!box) return { canvas, id: '' }
  const id = freshId()
  return { canvas: withGroup(canvas, { id, type: 'group', ...wholeBox(grown(box, FRAME_ROOM)) }), id }
}
export function ungrouped(canvas: Canvas, picked: readonly string[]): { canvas: Canvas; ids: string[] } {
  const wanted = new Set(picked)
  const gone = new Set(canvas.nodes.flatMap(({ type, id }) => (type === 'group' && wanted.has(id) ? [id] : [])))
  if (!gone.size) return { canvas, ids: [] }
  const held = reach(canvas, [...gone])
  const left = without(canvas, gone)
  return { canvas: left, ids: left.nodes.flatMap(({ id }) => (held.has(id) ? [id] : [])) }
}
export function reattached(canvas: Canvas, id: string, end: 'from' | 'to', node: string): Canvas {
  const edge = canvas.edges.find((one) => one.id === id)
  if (!edge || !nodeById(canvas, node) || edge.fromNode === node || edge.toNode === node) return canvas
  return restyled(canvas, [id], { edge: (one) => put(put(one, `${end}Node`, node), `${end}Side`, null) })
}
export function withStroke(canvas: Canvas, stroke: InkStroke): Canvas {
  return { ...canvas, ink: [...canvas.ink, stroke] }
}
export function rubbedStroke(
  stroke: InkStroke,
  ats: readonly Point[],
  reach: number,
  whole: boolean,
  way: Box,
): InkStroke[] {
  if (!overlaps(strokeBox(stroke), grown(way, reach + stroke.size / 2 + 1))) return [stroke]
  let pieces: InkStroke[] = [stroke]
  for (const at of ats) {
    if (!pieces.length) break
    pieces = pieces.flatMap((piece) =>
      !nearStroke(piece, at, reach) ? [piece] : whole ? [] : erased(piece, at, reach),
    )
  }
  return pieces
}
export const withText = (canvas: Canvas, id: string, text: string): Canvas =>
  restyled(canvas, [id], {
    node: (node) => {
      if (node.type === 'text') return put(node, 'text', text)
      return node.type === 'shape' ? put(node, 'text', text || null) : node
    },
  })
export type TextNode = CanvasNode & { type: 'text' }
export const growsWithWords = (node: CanvasNode): node is TextNode =>
  node.type === 'text' && node.bare === true && !node.fit
export function grownWithWords(before: Canvas, after: Canvas, heightOf: (node: TextNode) => number): Canvas {
  if (after.nodes === before.nodes) return after
  const held = new Map(before.nodes.map((node) => [node.id, node]))
  const nodes = after.nodes.map((node) => {
    if (!growsWithWords(node)) return node
    const was = held.get(node.id)
    if (was?.type === 'text' && WORDS_FILL.every((key) => was[key] === node[key])) return node
    return put(node, 'height', heightOf(node) || node.height)
  })
  return { ...after, nodes }
}
const WORDS_FILL = ['text', 'width', 'height', 'size', 'bare'] as const
export function loneText(canvas: Canvas, picked: readonly string[]): TextNode | null {
  const node = picked.length === 1 && picked[0] ? nodeById(canvas, picked[0]) : undefined
  return node && growsWithWords(node) ? node : null
}
export const withWidth = (canvas: Canvas, id: string, wide: { x: number; width: number }): Canvas =>
  restyled(canvas, [id], { node: (node) => put(put(node, 'x', wide.x), 'width', wide.width) })
export function withCropped(
  canvas: Canvas,
  { id, file: was }: { id: string; file: string },
  file: string,
  size: { width: number; height: number },
): Canvas {
  return restyled(canvas, [id], {
    node: (node) =>
      node.type === 'file' && node.file === was
        ? { ...node, file, height: Math.max(1, Math.round((node.width * size.height) / size.width)) }
        : node,
  })
}
export function withLabel(canvas: Canvas, id: string, label: string): Canvas {
  const words = label.trim() || null
  return restyled(canvas, [id], {
    node: (node) => (node.type === 'group' ? put(node, 'label', words) : node),
    edge: (edge) => put(edge, 'label', words),
  })
}
export const withEnds = (canvas: Canvas, picked: readonly string[], from: boolean, to: boolean): Canvas =>
  restyled(canvas, picked, {
    edge: (edge) => put(put(edge, 'fromEnd', from ? 'arrow' : null), 'toEnd', to ? null : 'none'),
  })
export const coloured = (canvas: Canvas, picked: readonly string[], colour: string | null): Canvas =>
  restyled(canvas, picked, {
    node: (node) => put(node, 'color', colour),
    edge: (edge) => put(edge, 'color', colour),
    stroke: (stroke) => (colour ? put(stroke, 'color', colour) : stroke),
  })
export const locking = (canvas: Canvas, ids: readonly string[], locked: boolean): Canvas =>
  restyled(canvas, ids, { node: (node) => put(node, 'locked', locked || null) })
export const sized = (canvas: Canvas, picked: readonly string[], size: number): Canvas =>
  restyled(canvas, picked, { stroke: (stroke) => put(stroke, 'size', size) })
const plainSize = (node: CanvasNode): number => (node.type === 'text' && node.bare ? 16 : 13)
export const shownSize = (node: CanvasNode): number => (node.type === 'text' ? node.size : undefined) ?? plainSize(node)
export type WordsChange = { size: number } | { align: TextAlign | null }
export const wordsChanged = (canvas: Canvas, picked: readonly string[], change: WordsChange): Canvas =>
  restyled(canvas, picked, {
    node: (node) => {
      if (node.type !== 'text') return node
      if ('align' in change) return put(node, 'align', change.align)
      return put(node, 'size', change.size === plainSize(node) ? null : change.size)
    },
  })
export function scaledText(canvas: Canvas, was: TextNode, wide: number): Canvas {
  const from = shownSize(was)
  const size = textSized((from * wide) / was.width) ?? from
  const width = Math.round((was.width * size) / from)
  return wordsChanged(withWidth(canvas, was.id, { x: was.x, width }), [was.id], { size })
}
export function wordsLook(canvas: Canvas, picked: readonly string[]): { size: number; align: TextAlign | null } | null {
  const chosen = new Set(picked)
  const first = canvas.nodes.find((node) => node.type === 'text' && chosen.has(node.id))
  return first?.type === 'text' ? { size: shownSize(first), align: first.align ?? null } : null
}
const without = (canvas: Canvas, gone: ReadonlySet<string>): Canvas => ({
  ...canvas,
  nodes: canvas.nodes.filter((node) => !gone.has(node.id)),
  edges: canvas.edges.filter((edge) => ![edge.id, edge.fromNode, edge.toNode].some((id) => gone.has(id))),
  ink: canvas.ink.filter((stroke) => !gone.has(stroke.id)),
})
export function removed(canvas: Canvas, picked: readonly string[]): Canvas {
  const going = reach(canvas, picked)
  return going.size ? without(canvas, going) : canvas
}
export function connected(
  canvas: Canvas,
  fromNode: string,
  fromSide: Side,
  toNode: string,
  toSide: Side,
  head = true,
): { canvas: Canvas; id: string | null } {
  if (fromNode === toNode) return { canvas, id: null }
  if (!nodeById(canvas, fromNode) || !nodeById(canvas, toNode)) return { canvas, id: null }
  const already = canvas.edges.find(
    (edge) =>
      edge.fromNode === fromNode && edge.toNode === toNode && edge.fromSide === fromSide && edge.toSide === toSide,
  )
  if (already) return { canvas, id: already.id }
  const edge: CanvasEdge = {
    id: freshId(),
    fromNode,
    fromSide,
    toNode,
    toSide,
    ...(head ? {} : { toEnd: 'none' as const }),
  }
  return { canvas: { ...canvas, edges: [...canvas.edges, edge] }, id: edge.id }
}
export function subset(canvas: Canvas, picked: readonly string[]): Canvas {
  const taking = reach(canvas, picked)
  return {
    nodes: canvas.nodes.filter((node) => taking.has(node.id)),
    edges: canvas.edges.filter((edge) => taking.has(edge.fromNode) && taking.has(edge.toNode)),
    ink: canvas.ink.filter((stroke) => taking.has(stroke.id)),
    at: {},
    gone: {},
  }
}
type Things = Pick<Canvas, 'nodes' | 'edges' | 'ink'>
export function renewed(incoming: Things, dx = 0, dy = 0): Things {
  const renamed = new Map(incoming.nodes.map((node) => [node.id, freshId()]))
  return {
    nodes: incoming.nodes.map((node) => ({
      ...node,
      id: renamed.get(node.id) ?? node.id,
      x: node.x + dx,
      y: node.y + dy,
    })),
    edges: incoming.edges.flatMap((edge) => {
      const [fromNode, toNode] = [renamed.get(edge.fromNode), renamed.get(edge.toNode)]
      return fromNode && toNode ? [{ ...edge, id: freshId(), fromNode, toNode }] : []
    }),
    ink: incoming.ink.map((stroke) => ({ ...transformed(stroke, { dx, dy }), id: freshId() })),
  }
}
export const joined = (canvas: Canvas, { nodes, edges, ink }: Things): Canvas => ({
  ...canvas,
  nodes: [...canvas.nodes, ...nodes],
  edges: [...canvas.edges, ...edges],
  ink: [...canvas.ink, ...ink],
})
export function pasted(canvas: Canvas, incoming: Canvas, dx = 0, dy = 0): { canvas: Canvas; ids: string[] } {
  const made = renewed(incoming, dx, dy)
  const ids = [...made.nodes, ...made.ink].map((one) => one.id)
  return { canvas: ids.length ? joined(canvas, made) : canvas, ids }
}
export const copied = (canvas: Canvas, picked: readonly string[]): { canvas: Canvas; ids: string[] } =>
  pasted(canvas, subset(canvas, picked), GRID, GRID)
export const placedAt = (at: Point, width: number, height: number): Box => ({
  x: snapped(at.x - width / 2),
  y: snapped(at.y - height / 2),
  width,
  height,
})
