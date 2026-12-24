import { type Box, GRID, type HandleId, snapped } from '../../plane/src/api'

type Axis = 'x' | 'y'
interface Guide {
  axis: Axis
  at: number
  from: number
  to: number
}
export interface Snap {
  dx: number
  dy: number
  guides: Guide[]
}
interface Span {
  from: number
  to: number
}
interface Lined {
  by: number
  guides: Guide[]
}
export const NO_SNAP: Snap = { dx: 0, dy: 0, guides: [] }
const REACH = GRID / 2
const ACROSS = { x: 'y', y: 'x' } as const
const spanOf = (box: Box, axis: Axis): Span =>
  axis === 'x' ? { from: box.x, to: box.x + box.width } : { from: box.y, to: box.y + box.height }
const stops = ({ from, to }: Span): [number, number, number] => [from, (from + to) / 2, to]
function lined(axis: Axis, mine: readonly [number, ...number[]], along: Span, others: readonly Box[]): Lined {
  let best: { by: number; guide: Guide } | null = null
  for (const other of others) {
    const beside = spanOf(other, ACROSS[axis])
    for (const one of mine) {
      for (const at of stops(spanOf(other, axis))) {
        const by = at - one
        if (Math.abs(by) > REACH || (best && Math.abs(by) >= Math.abs(best.by))) continue
        const guide = { axis, at, from: Math.min(along.from, beside.from), to: Math.max(along.to, beside.to) }
        best = { by, guide }
      }
    }
  }
  return best ? { by: best.by, guides: [best.guide] } : { by: snapped(mine[0]) - mine[0], guides: [] }
}
const both = (one: (axis: Axis) => Lined): Snap => {
  const [x, y] = [one('x'), one('y')]
  return { dx: x.by, dy: y.by, guides: [...x.guides, ...y.guides] }
}
export const snapMove = (moving: Box, others: readonly Box[]): Snap =>
  both((axis) => lined(axis, stops(spanOf(moving, axis)), spanOf(moving, ACROSS[axis]), others))
export const snapPoint = (at: { x: number; y: number }, others: readonly Box[]): Snap =>
  both((axis) => lined(axis, [at[axis]], { from: at[ACROSS[axis]], to: at[ACROSS[axis]] }, others))
export const snapResize = (box: Box, handle: HandleId, others: readonly Box[]): Snap =>
  both((axis) => {
    const { from, to } = spanOf(box, axis)
    const [first, last] = axis === 'x' ? ['w', 'e'] : ['n', 's']
    const pulled = handle.includes(first) ? from : handle.includes(last) ? to : null
    if (pulled === null) return { by: 0, guides: [] }
    const along = spanOf(box, ACROSS[axis])
    const { by, guides } = lined(axis, [pulled], along, others)
    return { by, guides: guides.map((one) => ({ ...one, ...along })) }
  })
