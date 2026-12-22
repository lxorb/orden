import type { Heading } from './outline'

function offsetOf(text: string, line: number): number {
  let at = 0
  for (let count = 0; count < line; count++) {
    const end = text.indexOf('\n', at)
    if (end === -1) return text.length
    at = end + 1
  }
  return at
}
function headingAfter(headings: readonly Heading[], at: number): number {
  const level = headings[at]?.level ?? 0
  const next = headings.findIndex((one, index) => index > at && one.level <= level)
  return next === -1 ? headings.length : next
}
export function sectionSpan(
  text: string,
  headings: readonly Heading[],
  at: number,
): { from: number; to: number } | null {
  const heading = headings[at]
  if (!heading) return null
  const next = headings[headingAfter(headings, at)]
  return { from: offsetOf(text, heading.line), to: next ? offsetOf(text, next.line) : text.length }
}
export function movesSection(headings: readonly Heading[], from: number, to: number): boolean {
  return !!headings[from] && !!headings[to] && (to < from || to >= headingAfter(headings, from))
}
const writtenEnd = (text: string, from: number, to: number): number =>
  from + text.slice(from, to).replace(/\n\s*$/, '').length
export function moveSection(
  text: string,
  headings: readonly Heading[],
  from: number,
  to: number,
  caret = 0,
): { changes: { from: number; to: number; insert: string }[]; caret: number } | null {
  if (!movesSection(headings, from, to)) return null
  const moving = sectionSpan(text, headings, from)
  const target = sectionSpan(text, headings, to)
  if (!moving || !target) return null
  const down = to > from
  const [top, seam, end] = down ? [moving.from, moving.to, target.to] : [target.from, moving.from, moving.to]
  const upperEnd = writtenEnd(text, top, seam)
  const lowerEnd = writtenEnd(text, seam, end)
  const gap = text.slice(upperEnd, seam)
  const changes = down
    ? [
        { from: top, to: seam, insert: '' },
        { from: lowerEnd, to: lowerEnd, insert: gap + text.slice(top, upperEnd) },
      ]
    : [
        { from: top, to: top, insert: text.slice(seam, lowerEnd) + gap },
        { from: upperEnd, to: lowerEnd, insert: '' },
      ]
  if (caret < top || caret > lowerEnd) return { changes, caret }
  return {
    changes,
    caret: caret < seam ? Math.min(caret, upperEnd) + lowerEnd - upperEnd : caret - (seam - top),
  }
}
