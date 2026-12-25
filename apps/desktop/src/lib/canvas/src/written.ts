import { standing } from '@orden/markdown/canvas-diff'

export interface Replacement {
  from: number
  to: number
  insert: string
}
export interface Written {
  runs: readonly (readonly string[])[]
  sizes: readonly number[]
  text: string
}
export function written(runs: readonly (readonly string[])[]): Written {
  const sizes = runs.map((run) => run.reduce((size, piece) => size + piece.length, 0))
  return { runs, sizes, text: runs.flat().join('') }
}
export function changesBetween(before: Written, after: readonly (readonly string[])[]): Replacement[] | null {
  if (before.runs.length !== after.length) return null
  let base = 0
  return before.runs.flatMap((was, run) => {
    const changes = runChanges(was, after[run] ?? [], base)
    base += before.sizes[run] ?? 0
    return changes
  })
}
const SEVERAL = -1
function placesOf(pieces: readonly string[]): Map<string, number> {
  const places = new Map<string, number>()
  for (const [at, piece] of pieces.entries()) places.set(piece, places.has(piece) ? SEVERAL : at)
  return places
}
function runChanges(was: readonly string[], now: readonly string[], base: number): Replacement[] {
  const least = Math.min(was.length, now.length)
  let [head, tail] = [0, 0]
  while (head < least && was[head] === now[head]) head++
  while (tail < least - head && was.at(-1 - tail) === now.at(-1 - tail)) tail++
  const start = was.slice(0, head).reduce((at, piece) => at + piece.length, base)
  return changesWithin(was.slice(head, was.length - tail), now.slice(head, now.length - tail), start)
}
function changesWithin(was: readonly string[], now: readonly string[], base: number): Replacement[] {
  const [places, own] = [placesOf(now), placesOf(was)]
  const shared = was.flatMap((piece, from) => {
    const to = places.get(piece) ?? SEVERAL
    return piece && to !== SEVERAL && own.get(piece) === from ? [{ from, to }] : []
  })
  const stay = standing(shared, (one, other) => one.to < other.to)
  const out: Replacement[] = []
  let [one, other, at] = [0, 0, base]
  const pass = (to: number) => {
    for (; one < to; one++) at += was[one]?.length ?? 0
  }
  for (const { from, to } of [...shared.filter((_, index) => stay.has(index)), { from: was.length, to: now.length }]) {
    for (; one < from && other < to && was[one] === now[other]; other++) pass(one + 1)
    const start = at
    const insert = now.slice(other, to).join('')
    pass(from)
    if (at > start || insert) out.push({ from: start, to: at, insert })
    pass(from + 1)
    other = to + 1
  }
  return out
}
