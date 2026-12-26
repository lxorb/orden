import type { BlockContext, Element, Line, MarkdownConfig } from '@lezer/markdown'
import { fenceName } from './fences'
import { readsOnToTheEnd } from './reuse'
import { BACKTICK, isSpace, TILDE } from './syntax'

function fenceEnd(line: Line): number {
  if (line.next !== BACKTICK && line.next !== TILDE) return -1
  let pos = line.pos + 1
  while (pos < line.text.length && line.text.charCodeAt(pos) === line.next) pos++
  if (pos < line.pos + 3) return -1
  if (line.next === BACKTICK && line.text.includes('`', pos)) return -1
  return pos
}
function runEnd(line: Line, mark: number): number {
  let pos = line.pos
  if (line.indent - line.baseIndent < 4) while (pos < line.text.length && line.text.charCodeAt(pos) === mark) pos++
  return pos
}
function closerEnd(line: Line, mark: number, length: number): number {
  const pos = runEnd(line, mark)
  if (pos - line.pos < length) return -1
  if (line.skipSpace(pos) === line.text.length) return pos
  return fenceName(line.text.slice(line.pos)) === null ? -1 : line.text.trimEnd().length
}
export const depthOf = (line: Line): number => (line as Line & { depth: number }).depth
export const insideContainers = (cx: BlockContext, line: Line): boolean => depthOf(line) >= cx.depth
interface LineReadingState {
  line: Line
  stack: object[]
  block: object
}
interface Closers {
  last: readonly number[]
  end: number
}
const known = new WeakMap<object, Map<number, Closers>>()
export function closerAhead(
  cx: BlockContext,
  line: Line,
  mark: number,
  length: number,
  goesOn: typeof insideContainers,
  closer: () => number,
): boolean {
  const { block } = cx as unknown as LineReadingState
  const marks = known.get(block) ?? new Map<number, Closers>()
  const closers = marks.get(mark)
  if (closers && cx.lineStart < closers.end && (closers.last[length] ?? -1) <= cx.lineStart) {
    readsOnToTheEnd(cx)
    return false
  }
  const last: number[] = []
  const end = scanForCloser(cx, line, goesOn, () => {
    const run = closer()
    last.fill(cx.lineStart, 0, run + 1)
    while (last.length <= run) last.push(cx.lineStart)
    return run >= length
  })
  if (end !== null) known.set(block, marks.set(mark, { last, end }))
  return end === null
}
function scanForCloser(
  cx: BlockContext,
  line: Line,
  goesOn: typeof insideContainers,
  closes: () => boolean,
): number | null {
  const state = cx as unknown as LineReadingState
  const context = { ...state }
  const { markers, ...fields } = state.line
  const savedMarkers = markers.slice()
  const blocks = state.stack.map((block) => ({ ...block }))
  try {
    while (cx.nextLine()) {
      if (!goesOn(cx, line)) return cx.lineStart
      if (closes()) return null
    }
    return Infinity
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
const FencedCode: MarkdownConfig = {
  parseBlock: [
    {
      name: 'FencedCode',
      parse(cx: BlockContext, line: Line) {
        const end = fenceEnd(line)
        if (end < 0) return false
        const mark = line.next
        const length = end - line.pos
        const closer = () => (closerEnd(line, mark, 3) < 0 ? 0 : runEnd(line, mark) - line.pos)
        if (!closerAhead(cx, line, mark, length, insideContainers, closer)) return false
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
