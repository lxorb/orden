import type { Quad } from '../../pdf/src/api'
import { Refused } from '../../reader-verbs/src/api'

const MOST_RANGES = 100
export function pagesAsked(said: string | null, count: number): number[] {
  if (said === null) return Array.from({ length: count }, (_, at) => at + 1)
  const parts = said.split(',')
  if (parts.length > MOST_RANGES) {
    throw new Refused('bad_arguments', `pages names at most ${MOST_RANGES} ranges`)
  }
  const pages = new Set<number>()
  for (const part of parts) {
    const [from, to] = part.split('-').map((one) => Number(one.trim()))
    const last = to ?? from
    if (from === undefined || last === undefined || !Number.isInteger(from) || !Number.isInteger(last)) {
      throw new Refused('bad_arguments', 'pages is like 1-3,7')
    }
    for (let page = Math.max(1, from); page <= Math.min(last, count); page++) pages.add(page)
  }
  return [...pages].sort((one, other) => one - other)
}
export interface Run {
  str: string
  transform: number[]
  width: number
  height: number
  hasEOL?: boolean
}
export function runsOf(items: readonly unknown[]): Run[] {
  return items.filter((item): item is Run => 'str' in (item as Partial<Run>))
}
export function laidOut(runs: readonly Run[]): { text: string; starts: number[] } {
  const parts: string[] = []
  const starts: number[] = []
  let length = 0
  let baseline: number | null = null
  for (const run of runs) {
    const y = run.transform[5] ?? 0
    if (baseline !== null && Math.abs(y - baseline) > 0.5 && !/\s$/.test(parts.at(-1) ?? '')) {
      parts.push('\n')
      length += 1
    }
    starts.push(length)
    if (run.str) parts.push(run.str)
    length += run.str.length
    if (run.hasEOL) {
      parts.push('\n')
      length += 1
    }
    baseline = y
  }
  return { text: parts.join(''), starts }
}
function folded(text: string): { text: string; at: number[] } {
  let out = ''
  const at: number[] = []
  let space = false
  for (let index = 0; index < text.length; index++) {
    const character = text[index] ?? ''
    if (/\s/.test(character)) {
      space = out.length > 0
      continue
    }
    if (space) {
      out += ' '
      at.push(index)
      space = false
    }
    out += character
    at.push(index)
  }
  return { text: out, at }
}
export function quoteIn(runs: readonly Run[], quote: string): { from: number; to: number }[] {
  const whole = folded(laidOut(runs).text)
  const wanted = folded(quote).text
  if (!wanted) return []
  const found: { from: number; to: number }[] = []
  for (let at = whole.text.indexOf(wanted); at !== -1; at = whole.text.indexOf(wanted, at + 1)) {
    const from = whole.at[at] ?? 0
    const to = (whole.at[at + wanted.length - 1] ?? from) + 1
    found.push({ from, to })
  }
  return found
}
export function quadsOver(runs: readonly Run[], from: number, to: number): Quad[] {
  const lines = new Map<number, { left: number; right: number; top: number; bottom: number }>()
  const { starts } = laidOut(runs)
  for (const [index, run] of runs.entries()) {
    const start = starts[index] ?? 0
    const end = start + run.str.length
    if (end <= from || start >= to || !run.str.length) continue
    const [, , , , x = 0, y = 0] = run.transform
    const share = (at: number) => (at - start) / run.str.length
    const left = x + run.width * share(Math.max(from, start))
    const right = x + run.width * share(Math.min(to, end))
    const size = run.height || Math.abs(run.transform[3] ?? 0)
    const box = { left, right, top: y + size * 0.8, bottom: y - size * 0.2 }
    const line = lines.get(Math.round(y)) ?? box
    lines.set(Math.round(y), {
      left: Math.min(line.left, box.left),
      right: Math.max(line.right, box.right),
      top: Math.max(line.top, box.top),
      bottom: Math.min(line.bottom, box.bottom),
    })
  }
  return [...lines.values()].map(({ left, right, top, bottom }) => [left, top, right, top, right, bottom, left, bottom])
}
