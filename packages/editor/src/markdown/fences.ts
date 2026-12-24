import { TreeFragment, type Input, type PartialParse, type Tree } from '@lezer/common'
import type { BlockContext, Element, Line, MarkdownConfig, MarkdownParser } from '@lezer/markdown'
import { fenceName } from '@orden/markdown/fences'
import { enclosing } from '../nodes'
import { commentsAt, frontMatterEnd, sameTextUpTo } from './comment-state'
import { BACKTICK, isSpace, TILDE } from './syntax'

function fenceEnd(line: Line): number {
  if (line.next !== BACKTICK && line.next !== TILDE) return -1
  let pos = line.pos + 1
  while (pos < line.text.length && line.text.charCodeAt(pos) === line.next) pos++
  if (pos < line.pos + 3) return -1
  if (line.next === BACKTICK && line.text.includes('`', pos)) return -1
  return pos
}
function closerEnd(line: Line, mark: number, length: number): number {
  let pos = line.pos
  if (line.indent - line.baseIndent < 4) while (pos < line.text.length && line.text.charCodeAt(pos) === mark) pos++
  if (pos - line.pos < length) return -1
  if (line.skipSpace(pos) === line.text.length) return pos
  return fenceName(line.text.slice(line.pos)) === null ? -1 : line.text.trimEnd().length
}
export const depthOf = (line: Line): number => (line as Line & { depth: number }).depth
export const insideContainers = (cx: BlockContext, line: Line): boolean => depthOf(line) >= cx.depth
interface LineReadingState {
  line: Line
  stack: object[]
}
const unclosed = new WeakMap<BlockContext, Map<number, number>>()
export function closerAhead(
  cx: BlockContext,
  line: Line,
  mark: number,
  length: number,
  goesOn: typeof insideContainers,
  closes: () => boolean,
): boolean {
  const at = cx.lineStart + line.pos
  const atTop = cx.depth === 1
  const shortest = atTop ? unclosed.get(cx)?.get(mark) : undefined
  const found = (shortest === undefined || length < shortest) && scanForCloser(cx, line, goesOn, closes)
  if (!found) declining?.push(at)
  if (!found && atTop) {
    const seen = unclosed.get(cx) ?? new Map<number, number>()
    seen.set(mark, Math.min(seen.get(mark) ?? length, length))
    unclosed.set(cx, seen)
  }
  return found
}
function scanForCloser(cx: BlockContext, line: Line, goesOn: typeof insideContainers, closes: () => boolean): boolean {
  const state = cx as unknown as LineReadingState
  const context = { ...state }
  const { markers, ...fields } = state.line
  const savedMarkers = markers.slice()
  const blocks = state.stack.map((block) => ({ ...block }))
  try {
    while (cx.nextLine() && goesOn(cx, line)) if (closes()) return true
    return false
  } finally {
    Object.assign(state, context)
    Object.assign(state.line, fields)
    state.line.markers.length = 0
    state.line.markers.push(...savedMarkers)
    blocks.forEach((block, i) => {
      const still = state.stack[i]
      if (still) Object.assign(still, block)
    })
  }
}
function addCodeText(cx: BlockContext, marks: Element[], from: number, to: number) {
  const last = marks.at(-1)
  const name = last ? cx.parser.nodeSet.types[last.type]?.name : undefined
  if (last?.to === from && name === 'CodeText') {
    marks[marks.length - 1] = cx.elt('CodeText', last.from, to)
  } else {
    marks.push(cx.elt('CodeText', from, to))
  }
}
function opensFence(node: { from: number; to: number }, input: Input): boolean {
  if (node.to - node.from < 3) return false
  const start = input.read(node.from, node.from + 3)
  return start === '```' || start === '~~~'
}
const openFences = new WeakMap<Tree, readonly number[]>()
let declining: number[] | null = null
interface Outer {
  readonly baseParse?: PartialParse | null | undefined
}
const parsedFrom = new WeakMap<Tree, Input>()
function watchDeclines(parse: PartialParse, input: Input): PartialParse & Outer {
  const found: number[] = []
  return {
    get parsedPos() {
      return parse.parsedPos
    },
    get stoppedAt() {
      return parse.stoppedAt
    },
    get baseParse() {
      return (parse as Outer).baseParse
    },
    stopAt(pos: number) {
      parse.stopAt(pos)
    },
    advance() {
      const outer = declining
      declining = found
      try {
        const tree = parse.advance()
        if (tree) {
          openFences.set(tree, found)
          parsedFrom.set(tree, input)
        }
        return tree
      } finally {
        declining = outer
      }
    },
  }
}
function scanForOpenFences(tree: Tree, input: Input): readonly number[] {
  const found: number[] = []
  tree.iterate({
    enter(node) {
      if (!node.type.is('Block')) return false
      if (!node.type.is('LeafBlock')) return true
      if (node.name === 'FencedCode' || node.name === 'CodeBlock') return false
      if (opensFence(node, input)) found.push(node.from)
      return false
    },
  })
  openFences.set(tree, found)
  return found
}
function leafBlockAt(tree: Tree, pos: number): { from: number; to: number } {
  let found = tree.resolveInner(pos, 1)
  for (const node of enclosing(found)) {
    found = node
    if (node.type.is('LeafBlock')) break
  }
  return { from: found.from, to: found.to }
}
function withoutUnclosedFences(fragments: readonly TreeFragment[], input: Input): readonly TreeFragment[] {
  const out: TreeFragment[] = []
  for (const fragment of fragments) {
    const { tree, offset } = fragment
    const open = openFences.get(tree) ?? scanForOpenFences(tree, input)
    let from = fragment.from
    for (const position of open) {
      const block = leafBlockAt(tree, position)
      const blockFrom = block.from - offset
      const blockTo = block.to - offset
      if (blockFrom < from || blockTo > fragment.to) continue
      if (blockFrom > from) {
        out.push(new TreeFragment(from, blockFrom, tree, offset, from === fragment.from && fragment.openStart, true))
      }
      from = blockTo
    }
    if (from === fragment.from) out.push(fragment)
    else if (from < fragment.to) out.push(new TreeFragment(from, fragment.to, tree, offset, true, fragment.openEnd))
  }
  return out
}
function startsLine(input: Input, at: number): boolean {
  return at === 0 || input.read(at - 1, at) === '\n'
}
function readsAlikeFrom(from: number, to: number, offset: number, input: Input, before: Input): number {
  if (startsLine(input, from) && startsLine(before, from + offset) && standsAlike(from)) return from
  const text = input.read(from, to)
  for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', end + 1)) {
    if (standsAlike(from + end + 1)) return from + end + 1
  }
  return to
  function standsAlike(at: number): boolean {
    return commentsAt(input, at).standing === commentsAt(before, at + offset).standing
  }
}
function withoutStaleStarts(fragments: readonly TreeFragment[], input: Input): readonly TreeFragment[] {
  const kept: TreeFragment[] = []
  let end = 0
  let shift = 0
  let trusted = true
  const first = fragments[0]
  const earlier = first ? parsedFrom.get(first.tree) : undefined
  if (first && earlier && first.from === 0 && first.offset === 0) {
    sameTextUpTo(input, earlier, first.to)
  }
  for (const { from, to, tree, offset, openStart, openEnd } of fragments) {
    const before = parsedFrom.get(tree)
    const unchanged: boolean =
      trusted &&
      before !== undefined &&
      offset === shift &&
      input.read(end, from) === before.read(end + shift, from + shift)
    const words = before ? Math.max(from, frontMatterEnd(input), frontMatterEnd(before) - offset) : to
    const alike: number = unchanged || !before || words >= to ? words : readsAlikeFrom(words, to, offset, input, before)
    trusted = alike < to
    if (trusted) kept.push(new TreeFragment(alike, to, tree, offset, openStart || alike > from, openEnd))
    end = to
    shift = offset
  }
  return kept
}
function lineStart(input: Input, at: number): number {
  let from = at
  while (!startsLine(input, from)) from--
  return from
}
function withoutLineAboveEdit(fragments: readonly TreeFragment[], input: Input): readonly TreeFragment[] {
  return fragments.flatMap((fragment) => {
    const { from, tree, offset, openStart, openEnd } = fragment
    if (!openEnd) return [fragment]
    const to = lineStart(input, fragment.to) - 1
    return to > from ? [new TreeFragment(from, to, tree, offset, openStart, true)] : []
  })
}
function parserOf(parse: PartialParse): MarkdownParser | null {
  const own = (parse as { parser?: MarkdownParser }).parser
  if (own) return own
  return (parse as { baseParse?: { parser?: MarkdownParser } }).baseParse?.parser ?? null
}
const alreadyCut = new WeakSet<readonly TreeFragment[]>()
const FencedCode: MarkdownConfig = {
  wrap(inner, input, fragments, ranges) {
    if (alreadyCut.has(fragments)) return inner
    if (fragments.length === 0) return watchDeclines(inner, input)
    const cuts = [withoutUnclosedFences, withoutStaleStarts, withoutLineAboveEdit]
    const cut = cuts.reduce((left, one) => one(left, input), fragments)
    const parser = parserOf(inner)
    if (!parser) return watchDeclines(inner, input)
    alreadyCut.add(cut)
    return watchDeclines(parser.startParse(input, cut, ranges), input)
  },
  parseBlock: [
    {
      name: 'FencedCode',
      parse(cx: BlockContext, line: Line) {
        const end = fenceEnd(line)
        if (end < 0) return false
        const mark = line.next
        const length = end - line.pos
        const closes = () => closerEnd(line, mark, length) >= 0
        if (!closerAhead(cx, line, mark, length, insideContainers, closes)) return false
        const from = cx.lineStart + line.pos
        const infoFrom = line.skipSpace(end)
        let infoTo = line.text.length
        while (infoTo > infoFrom && isSpace(line.text.charCodeAt(infoTo - 1))) infoTo--
        const marks: Element[] = [cx.elt('CodeMark', from, from + length)]
        if (infoFrom < infoTo) marks.push(cx.elt('CodeInfo', cx.lineStart + infoFrom, cx.lineStart + infoTo))
        for (
          let first = true, empty = true, hasLine = false;
          cx.nextLine() && insideContainers(cx, line);
          first = false
        ) {
          const closer = closerEnd(line, mark, length)
          if (closer >= 0) {
            marks.push(...line.markers)
            if (empty && hasLine) addCodeText(cx, marks, cx.lineStart - 1, cx.lineStart)
            marks.push(cx.elt('CodeMark', cx.lineStart + line.pos, cx.lineStart + closer))
            cx.nextLine()
            break
          }
          hasLine = true
          if (!first) {
            addCodeText(cx, marks, cx.lineStart - 1, cx.lineStart)
            empty = false
          }
          marks.push(...line.markers)
          const textFrom = cx.lineStart + line.basePos
          const textTo = cx.lineStart + line.text.length
          if (textFrom < textTo) {
            addCodeText(cx, marks, textFrom, textTo)
            empty = false
          }
        }
        cx.addElement(cx.elt('FencedCode', from, cx.prevLineEnd(), marks))
        return true
      },
    },
  ],
}
export { FencedCode }
