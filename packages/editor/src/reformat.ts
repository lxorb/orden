import type { SyntaxNode, Tree } from '@lezer/common'
import type { StateCommand } from '@codemirror/state'
import { appliedEdits, oneEdit, type TextEdit } from '@orden/markdown/edits'
import { closesFence, fenceMark } from '@orden/markdown/fences'
import { frontMatterBlock } from '@orden/markdown/front-matter'
import { NOT_PROSE } from './code'
import { ordenMarkdownParser } from './markdown/extensions'
import { parseTable, serializeTable } from './table/model'

const VERBATIM = new Set([...NOT_PROSE, 'HorizontalRule', 'HardBreak', 'Wikilink', 'LinkLabel', 'LinkReference'])
export const reformat = (source: string): string => appliedEdits(source, tidying(source))
function tidying(source: string): TextEdit[] {
  const lines = source.split('\n')
  const rows = tidyRows(source, lines)
  const edits: TextEdit[] = []
  const put = (at: number, was: string, now: string) => {
    const edit = oneEdit(was, now)
    if (edit) edits.push({ from: at + edit.from, to: at + edit.to, insert: edit.insert })
  }
  let start = 0
  for (const [index, row] of rows.entries()) {
    const line = lines[index] ?? ''
    if (row === null) edits.push({ from: start, to: start + line.length + 1, insert: '' })
    else put(start, line, row)
    start += line.length + 1
  }
  const end = Math.max(0, start - 1)
  put(end, source.slice(end), '\n')
  return edits
}
function tidyRows(source: string, lines: string[]): (string | null)[] {
  const out: (string | null)[] = []
  const tree = ordenMarkdownParser.parse(source)
  const kept = verbatim(tree, lines)
  const tables = tableStarts(tree, lines)
  let index = 0
  let blanks = 0
  const matter = readFrontMatter(source)
  if (matter) {
    for (const line of lines.slice(0, matter)) out.push(line)
    index = matter
  }
  while (index < lines.length) {
    const line = lines[index] ?? ''
    const stretches = kept[index] ?? []
    const mark = fenceMark(line)
    if (mark) {
      out.push(line)
      index += 1
      while (index < lines.length) {
        const inside = lines[index] ?? ''
        out.push(inside)
        index += 1
        if (closesFence(inside, mark)) break
      }
      blanks = 0
      continue
    }
    const tableEnd = tables.get(index)
    const table = tableEnd === undefined ? null : readTable(lines, index, tableEnd)
    if (table) {
      for (const row of table) out.push(row)
      index += table.length
      blanks = 0
      continue
    }
    if (!line.trim() && !stretches.length) {
      blanks += 1
      out.push(blanks > 1 ? null : '')
      index += 1
      continue
    }
    blanks = 0
    out.push(tidyAround(line, stretches))
    index += 1
  }
  while (out.length && !out.at(-1)?.trim()) out.pop()
  return out
}
function readFrontMatter(source: string): number | null {
  const block = frontMatterBlock(source)
  return block && source.slice(0, block.close).split('\n').length
}
function tableStarts(tree: Tree, lines: readonly string[]): Map<number, number> {
  const spans = new Map<number, number>()
  tree.iterate({
    enter(node) {
      if (node.name === 'Blockquote' || node.name === 'ListItem') return false
      if (node.name !== 'Table') return true
      spans.set(node.from, node.to)
      return false
    },
  })
  const found = new Map<number, number>()
  const starts: number[] = []
  let start = 0
  for (const line of lines) {
    starts.push(start)
    start += line.length + 1
  }
  for (const [index, line] of lines.entries()) {
    const to = spans.get((starts[index] ?? 0) + line.length - line.trimStart().length)
    if (to === undefined) continue
    let end = index + 1
    while (end < lines.length && (starts[end] ?? 0) < to) end += 1
    found.set(index, end)
  }
  return found
}
function readTable(lines: string[], start: number, end: number): string[] | null {
  if (!lines[start]?.includes('|')) return null
  const model = parseTable(lines.slice(start, end).join('\n'))
  const rows = model && serializeTable(model).split('\n')
  return rows?.length === end - start ? rows : null
}
function verbatim(tree: Tree, lines: readonly string[]): [number, number][][] {
  const ranges: [number, number][] = []
  tree.iterate({
    enter(node) {
      if (node.name === 'BulletList') markersOfNeighbours(node.node, ranges)
      if (!VERBATIM.has(node.name)) return true
      ranges.push([node.from, node.to])
      return false
    },
  })
  let start = 0
  return lines.map((line) => {
    const end = start + line.length
    const within = ranges
      .filter(([from, to]) => from <= end && to > start)
      .map(([from, to]): [number, number] => [Math.max(from, start) - start, Math.min(to, end) - start])
    start = end + 1
    return within
  })
}
function markersOfNeighbours(list: SyntaxNode, ranges: [number, number][]) {
  if (list.prevSibling?.name !== 'BulletList' && list.nextSibling?.name !== 'BulletList') return
  for (let item = list.firstChild; item; item = item.nextSibling) {
    const mark = item.getChild('ListMark')
    if (mark) ranges.push([mark.from, mark.to])
  }
}
function tidyAround(line: string, kept: readonly [number, number][]): string {
  const isKept = (at: number) => kept.some(([from, to]) => at >= from && at < to)
  const tidied = tidy(line.replace(/\S/g, (char, at: number) => (isKept(at) ? 'x' : char)))
  return line.replace(/[^]/g, (char, at: number) => (isKept(at) ? char : tidied.charAt(at)))
}
const tidy = (line: string): string =>
  line
    .replace(/^(\s*)\*(\s+)/, '$1-$2')
    .replace(/(^|[\s(])__(\S(?:[^_]*\S)?)__(?=[\s).,;:!?]|$)/g, '$1**$2**')
    .replace(/(^|[\s(])_(\S(?:[^_]*\S)?)_(?=[\s).,;:!?]|$)/g, '$1*$2*')
    .replace(/^(#{1,6}\s+.*?)\s+#+\s*$/, '$1')
    .replace(/[ \t]+$/, '')
export const reformatDocument: StateCommand = ({ state, dispatch }) => {
  const changes = tidying(state.doc.toString())
  if (!changes.length) return false
  dispatch(state.update({ changes }))
  return true
}
