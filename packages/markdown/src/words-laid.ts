import { type CanvasNode, growsWithWords, shownSize, type TextNode, wordsRoom } from './canvas'
import { bareOf, isHeading, isNumbered, leadOf } from './lead'

export type Wide = (text: string, size: number) => number
const FULL_WIDTH = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/
const PIECES =
  /\s+|[\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]|[^\s\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]+/g
export const guessedWide: Wide = (text, size) =>
  Array.from(text).reduce((sum, letter) => sum + (FULL_WIDTH.test(letter) ? 1 : 0.52), 0) * size

function parted(line: string): { marker: string; words: string } {
  const lead = leadOf(line)
  if (!lead.marker) return { marker: '', words: bareOf(line) }
  const marker = isNumbered(lead) ? line.slice(lead.quote, lead.item) : `${line.slice(lead.quote, lead.indent)}• `
  return { marker, words: line.slice(lead.item) }
}
const plainWords = (words: string): string =>
  words
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/([*_~`])(.+?)\1/g, '$2')
    .replace(/!?\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/g, (_all, target: string, shown?: string) =>
      (shown ?? target).trim(),
    )
    .replace(/!?\[([^[\]]*)\]\([^[)]*\)/g, '$1')
function brokenLine(line: string, room: number, wide: (text: string) => number): string[] {
  const out: string[] = []
  let row = ''
  let across = 0
  const next = () => {
    if (row.trim()) out.push(row.trimEnd())
    row = ''
    across = 0
  }
  const put = (part: string, far: number) => {
    if (across + far > room && part.trim()) next()
    row += part
    across += far
  }
  for (const piece of line.match(PIECES) ?? []) {
    const far = wide(piece)
    if (far <= room || !piece.trim()) {
      put(piece, far)
      continue
    }
    next()
    for (const letter of piece) put(letter, wide(letter))
  }
  return [...out, row.trimEnd()]
}
const LIST_INSET = 1.2
export const plainLines = (text: string, room: number, size: number, wide: Wide): string[] =>
  text.split('\n').flatMap((line) => {
    const { marker, words } = parted(line)
    const inner = marker ? room - LIST_INSET * size : room
    const [first = '', ...rest] = brokenLine(plainWords(words), inner, (part) => wide(part, size))
    return [(marker + first).trimEnd(), ...rest]
  })

const WORDS_LINE = 1.55
const RIM = { across: 14, down: 10 }
function withoutUnseenLines(text: string): string {
  const paragraph = (line: string) => !!line.trim() && !isHeading(line)
  let last = ''
  const lines = text.split('\n')
  const seen = lines.filter((line, at) => {
    if (line.trim()) {
      last = line
      return true
    }
    const next = lines[at + 1] ?? ''
    return paragraph(next) && !leadOf(next).marker && paragraph(last)
  })
  return seen.join('\n')
}
export function wordsLaid(node: TextNode, wide: Wide = guessedWide): { lines: string[]; step: number; height: number } {
  const size = shownSize(node)
  const step = WORDS_LINE * size
  const lines = plainLines(withoutUnseenLines(node.text), wordsRoom(node).width - RIM.across, size, wide)
  return { lines, step, height: Math.ceil(lines.length * step) + RIM.down }
}
export const heightSeen = (node: CanvasNode, wide?: Wide): number =>
  growsWithWords(node) ? Math.max(node.height, wordsLaid(node, wide).height) : node.height
