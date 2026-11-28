import { lineDiff, type Row } from '@orden/markdown/line-diff'

export type Change = 'same' | 'added' | 'removed'
export type Shape = 'heading' | 'item' | 'code' | 'quote' | 'text' | 'gap'
export interface Part {
  change: Change
  text: string
}
export interface Block {
  shape: Shape
  level: number
  parts: Part[]
}
interface Line {
  shape: Shape
  level: number
  text: string
}
const HEADING = /^(#{1,6})\s+(.*)$/
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/
const QUOTE = /^>\s?(.*)$/
const FENCE = /^\s*(```|~~~)/
export function plain(text: string): string {
  return text
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*|__|~~|==/g, '')
}
function shaped(lines: readonly string[]): Line[] {
  let fenced = false
  return lines.map((line): Line => {
    if (FENCE.test(line)) {
      fenced = !fenced
      return { shape: 'code', level: 0, text: line }
    }
    if (fenced) return { shape: 'code', level: 0, text: line }
    if (!line.trim()) return { shape: 'gap', level: 0, text: '' }
    const heading = HEADING.exec(line)
    if (heading) return { shape: 'heading', level: heading[1]?.length ?? 1, text: plain(heading[2] ?? '') }
    const item = ITEM.exec(line)
    if (item) return { shape: 'item', level: 0, text: plain(item[1] ?? '') }
    const quote = QUOTE.exec(line)
    if (quote) return { shape: 'quote', level: 0, text: plain(quote[1] ?? '') }
    return { shape: 'text', level: 0, text: plain(line) }
  })
}
const tokens = (text: string): string[] => text.match(/\s+|\S+/g) ?? []
function joined(parts: Part[]): Part[] {
  const out: Part[] = []
  for (const part of parts) {
    const last = out.at(-1)
    if (last?.change === part.change) last.text += part.text
    else if (part.text) out.push({ ...part })
  }
  return out
}
export function wordParts(before: string, after: string): Part[] {
  const rows = lineDiff(tokens(before).join('\n'), tokens(after).join('\n'))
  return joined(rows.map((row) => ({ change: row.change, text: row.text })))
}
const ALIKE = 0.4
function alike(parts: readonly Part[], was: string, is: string): boolean {
  let kept = 0
  for (const part of parts) if (part.change === 'same') kept += part.text.trim().length
  return kept > 0 && kept >= ALIKE * Math.min(was.trim().length, is.trim().length)
}
function block(line: Line, change: Change): Block {
  return { shape: line.shape, level: line.level, parts: [{ change, text: line.text }] }
}
const lf = (text: string): string => text.replace(/\r\n?/g, '\n')
export function marked(was: string | null, is: string): Block[] {
  const after = lf(is)
  const now = shaped(after.split('\n'))
  if (was === null) return now.map((line) => block(line, 'same'))
  const before = lf(was)
  const old = shaped(before.split('\n'))
  const rows = lineDiff(before, after)
  const out: Block[] = []
  let removed: Line[] = []
  let added: Line[] = []
  const settle = () => {
    const paired = Math.min(removed.length, added.length)
    for (let at = 0; at < paired; at++) {
      const was = removed[at]
      const is = added[at]
      if (!was || !is) continue
      const parts = wordParts(was.text, is.text)
      if (alike(parts, was.text, is.text)) out.push({ shape: is.shape, level: is.level, parts })
      else out.push(block(was, 'removed'), block(is, 'added'))
    }
    for (const line of removed.slice(paired)) out.push(block(line, 'removed'))
    for (const line of added.slice(paired)) out.push(block(line, 'added'))
    removed = []
    added = []
  }
  for (const row of rows) {
    if (row.change === 'same') {
      settle()
      out.push(block(lineAt(now, row), 'same'))
    } else if (row.change === 'removed') {
      removed.push(lineAt(old, row))
    } else {
      added.push(lineAt(now, row))
    }
  }
  settle()
  return out.filter((one, at) => one.shape !== 'gap' || out[at - 1]?.shape !== 'gap')
}
function lineAt(lines: readonly Line[], row: Row): Line {
  const at = (row.change === 'removed' ? row.before : row.after) ?? 0
  return lines[at - 1] ?? { shape: 'text', level: 0, text: row.text }
}
export function tally(blocks: readonly Block[]): number {
  let changed = 0
  for (const one of blocks) if (one.parts.some((part) => part.change !== 'same')) changed++
  return changed
}
