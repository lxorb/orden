export interface Span {
  first: number
  last: number
  above: number
  below: number
}
export function autoScrollBy(y: number, room: number, edge: number, most: number): number {
  if (room <= 0 || edge <= 0) return 0
  if (y < edge) return -most * Math.min((edge - y) / edge, 1)
  if (y > room - edge) return most * Math.min((y - (room - edge)) / edge, 1)
  return 0
}
export function slotsFor(held: ReadonlyMap<string, number>, keys: readonly string[]): Map<string, number> {
  const out = new Map<string, number>()
  const numbers = [...held.values()].sort((one, other) => one - other)
  let next = (numbers.at(-1) ?? -1) + 1
  if (keys.some((key) => held.has(key))) {
    for (const key of keys) out.set(key, held.get(key) ?? next++)
    return out
  }
  keys.forEach((key, at) => out.set(key, numbers[at] ?? next++))
  return out
}
export interface Anchor {
  key: string
  offset: number
}
export function anchorAt(heights: Heights, keys: readonly string[], top: number): Anchor | null {
  const index = heights.at(top)
  const key = keys[index]
  return key === undefined ? null : { key, offset: heights.top(index) - top }
}
export function anchored(heights: Heights, keys: readonly string[], anchor: Anchor): number | null {
  const index = keys.indexOf(anchor.key)
  return index === -1 ? null : heights.top(index) - anchor.offset
}
export class Heights {
  private readonly tree: Float64Array
  private readonly own: Float64Array
  private sum = 0
  constructor(count: number, heightOf: (index: number) => number) {
    this.own = Float64Array.from({ length: count }, (_, index) => heightOf(index))
    this.tree = new Float64Array(count + 1)
    const tree = this.tree
    for (let i = 1; i <= count; i++) {
      const own = this.own[i - 1] ?? 0
      tree[i] = (tree[i] ?? 0) + own
      const parent = i + (i & -i)
      if (parent <= count) tree[parent] = (tree[parent] ?? 0) + (tree[i] ?? 0)
      this.sum += own
    }
  }
  get count(): number {
    return this.own.length
  }
  get total(): number {
    return this.sum
  }
  heightOf(index: number): number {
    return this.own[index] ?? 0
  }
  set(index: number, height: number): number {
    if (index < 0 || index >= this.own.length) return 0
    const delta = height - (this.own[index] ?? 0)
    if (delta === 0) return 0
    this.own[index] = height
    this.sum += delta
    for (let i = index + 1; i <= this.own.length; i += i & -i) {
      this.tree[i] = (this.tree[i] ?? 0) + delta
    }
    return delta
  }
  top(index: number): number {
    let sum = 0
    for (let i = Math.min(index, this.own.length); i > 0; i -= i & -i) sum += this.tree[i] ?? 0
    return sum
  }
  at(y: number): number {
    const count = this.own.length
    if (count === 0) return 0
    if (y <= 0) return 0
    let index = 0
    let left = y
    for (let step = 1 << Math.floor(Math.log2(count)); step > 0; step >>= 1) {
      const next = index + step
      const size = this.tree[next] ?? 0
      if (next <= count && size <= left) {
        index = next
        left -= size
      }
    }
    return Math.min(index, count - 1)
  }
  span(top: number, room: number, spare: number): Span {
    if (this.count === 0) return { first: 0, last: -1, above: 0, below: 0 }
    const first = this.at(top - spare)
    const last = this.at(top + room + spare)
    return { first, last, above: this.top(first), below: Math.max(0, this.total - this.top(last + 1)) }
  }
}
