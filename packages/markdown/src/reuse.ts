import { type Input, NodeProp, type PartialParse, type Tree, type TreeCursor, type TreeFragment } from '@lezer/common'
import type { BlockContext, MarkdownConfig } from '@lezer/markdown'

interface OpenBlock {
  readonly from: number
  readonly hash: number
  readonly children: Tree[]
  readonly positions: number[]
  end: number
  addChild(child: Tree, at: number): void
}
interface Context {
  readonly input: Input
  readonly ranges: readonly { from: number }[]
  readonly to: number
  readonly stoppedAt: number | null
  readonly absoluteLineStart: number
  readonly absoluteLineEnd: number
  readonly stack: readonly OpenBlock[]
  readonly block: OpenBlock
  fragments: Reuse | null
  scanLine: (start: number) => { end: number }
  addNode: (block: number | Tree, from: number, to?: number) => void
  addElement: (element: unknown) => void
  finishContext: () => void
}
interface Answer {
  at: number
  said: boolean
  ask: Question
}
interface Basis {
  to: number
  toEnd: boolean
  asked: Answer[]
}
interface Kept extends Readonly<Omit<Basis, 'asked'>> {
  readonly asked: readonly Answer[]
  ends: readonly number[]
}
type Question = (input: Input, at: number) => boolean

const KEPT = new NodeProp<Kept>({ perNode: true })
const readings = new WeakMap<BlockContext, Reading>()

export function asks(cx: BlockContext, at: number, ask: Question): boolean {
  const said = ask((cx as unknown as Context).input, at)
  readings.get(cx)?.asked({ at, said, ask })
  return said
}
export const readsOnToTheEnd = (cx: BlockContext): void => readings.get(cx)?.toEnd()

const NONE: readonly never[] = []
function add(into: Basis, { to, toEnd, asked }: Basis | Kept, by = 0): void {
  into.to = Math.max(into.to, to + by)
  into.toEnd ||= toEnd
  for (const one of asked) into.asked.push({ ...one, at: one.at + by })
}

class Reading {
  private now: Basis
  private readonly open: Basis[] = []
  constructor(private readonly cx: Context) {
    this.now = this.line()
    const { scanLine, addNode, addElement, finishContext } = cx
    cx.scanLine = (start) => {
      const line = scanLine.call(cx, start)
      if (start >= cx.to) this.toEnd()
      else this.now.to = Math.max(this.now.to, line.end)
      return line
    }
    cx.addNode = (block, from, to) => {
      addNode.call(cx, block, from, to)
      this.added()
    }
    cx.addElement = (element) => {
      addElement.call(cx, element)
      this.added()
    }
    cx.finishContext = () => {
      const inside = this.open[cx.stack.length - 1]
      if (inside) add(this.now, inside)
      this.open.length = cx.stack.length - 1
      if (cx.stoppedAt !== null && cx.absoluteLineStart > cx.stoppedAt) this.now.to = Infinity
      finishContext.call(cx)
      this.added()
    }
  }
  asked(answer: Answer) {
    this.now.asked.push(answer)
  }
  toEnd() {
    this.now.to = this.cx.to
    this.now.toEnd = true
  }
  taken(basis: Basis | Kept, from = 0) {
    const depth = this.cx.stack.length - 1
    if (depth > 0) add((this.open[depth] ??= { to: -Infinity, toEnd: false, asked: [] }), basis, from)
  }
  private line(): Basis {
    return { to: this.cx.absoluteLineEnd, toEnd: this.cx.absoluteLineStart >= this.cx.to, asked: [] }
  }
  private added() {
    const { stack, block } = this.cx
    const child = block.children.at(-1) as (Tree & { props: Record<number, unknown> }) | undefined
    if (child?.type.is('Block')) {
      const at = block.from + (block.positions.at(-1) ?? 0)
      const { to, toEnd, asked } = this.now
      const kept: Kept = {
        to: to - at,
        toEnd,
        asked: asked.length ? asked.map((one) => ({ ...one, at: one.at - at })) : NONE,
        ends: stack.length > 1 ? stack.slice(1).map((one) => one.end - at) : NONE,
      }
      child.props[(KEPT as unknown as { id: number }).id] = kept
    }
    this.taken(this.now)
    this.now = this.line()
  }
}

class Reuse {
  private at = 0
  private cursor: TreeCursor | null = null
  constructor(
    private readonly fragments: readonly TreeFragment[],
    private readonly input: Input,
    private readonly reading: Reading,
  ) {}
  moveTo(pos: number, lineStart: number): boolean {
    let fragment = this.fragments[this.at]
    while (fragment && fragment.to <= pos) {
      fragment = this.fragments[++this.at]
      this.cursor = null
    }
    if (!fragment) return false
    const startsAlike = fragment.from === 0 && lineStart === 0 && fragment.offset === 0
    if (fragment.from >= lineStart && !startsAlike) return false
    const cursor = (this.cursor ??= fragment.tree.cursor())
    const wanted = pos + fragment.offset
    while (cursor.to <= wanted || cursor.from > wanted) if (!cursor.parent()) return false
    while (cursor.from < wanted || cursor.type.isTop) if (!cursor.childAfter(wanted)) return false
    return true
  }
  matches(hash: number): boolean {
    return this.cursor?.tree?.prop(NodeProp.contextHash) === hash
  }
  takeNodes(cx: Context): number {
    const { cursor } = this
    const fragment = this.fragments[this.at]
    if (!cursor || !fragment || cursor.from - fragment.offset > cx.absoluteLineEnd) return 0
    const { block, absoluteLineStart: start } = cx
    const taken: { tree: Tree; from: number; basis: Kept | null }[] = []
    let closed = 0
    do {
      const { tree } = cursor
      const from = cursor.from - fragment.offset
      if (!tree || cursor.to - fragment.offset > fragment.to) break
      const block = cursor.type.is('Block')
      const basis = block ? this.standing(tree, from, fragment) : null
      if (block && !basis) break
      taken.push({ tree, from, basis })
      if (block) closed = taken.length
    } while (cursor.nextSibling())
    let end = start
    for (const { tree, from, basis } of taken.slice(0, closed)) {
      block.addChild(tree, from - block.from)
      if (basis) this.reading.taken(basis, from)
      basis?.ends.forEach((at, depth) => {
        const holder = cx.stack[depth + 1]
        if (holder && at >= 0) holder.end = from + at
      })
      end = from + tree.length
    }
    if (closed) while (end < cx.to && this.input.read(end, end + 1) !== '\n') end++
    return end - start
  }
  private standing(tree: Tree, from: number, { to }: TreeFragment): Kept | null {
    const basis = tree.prop(KEPT)
    if (!basis) return null
    const end = from + basis.to
    const whole = to === this.input.length
    const same = basis.toEnd
      ? whole && end === to
      : end < to || (end === to && (whole || this.input.read(to, to + 1) === '\n'))
    return same && basis.asked.every(({ at, said, ask }) => ask(this.input, from + at) === said) ? basis : null
  }
}

const contextOf = (parse: PartialParse): Context | null => {
  const { baseParse } = parse as { baseParse?: PartialParse | null }
  return 'stack' in parse ? (parse as unknown as Context) : baseParse ? contextOf(baseParse) : null
}
export const ReadAgain: MarkdownConfig = {
  wrap(parse, input, fragments, ranges) {
    const cx = contextOf(parse)
    if (!cx) return parse
    cx.fragments = null
    if (ranges.length === 1 && ranges[0]?.from === 0) {
      const reading = new Reading(cx)
      readings.set(cx as unknown as BlockContext, reading)
      if (fragments.length) cx.fragments = new Reuse(fragments, input, reading)
    }
    return parse
  },
}
