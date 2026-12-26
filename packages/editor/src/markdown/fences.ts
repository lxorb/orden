import type { BlockContext, Element, Line, MarkdownConfig } from '@lezer/markdown'
import { fenceName } from '@orden/markdown/fences'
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
  const atTop = cx.depth === 1
  const shortest = atTop ? unclosed.get(cx)?.get(mark) : undefined
  const known = shortest !== undefined && length >= shortest
  if (known) readsOnToTheEnd(cx)
  const found = !known && scanForCloser(cx, line, goesOn, closes)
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
const FencedCode: MarkdownConfig = {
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
